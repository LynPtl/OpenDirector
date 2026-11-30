"""Authoritative user interactions owned by one Agent turn.

The gate is created by the host for a turn, exposed to tools through
RunContext, and persisted before any event is published. A tool call waits on
the gate; an answer resumes that call. The gate never infers a decision from
assistant text.
"""
import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Awaitable, Callable
from uuid import UUID, uuid5

from pydantic import BaseModel, Field, TypeAdapter

from opendirector.domain.projects import ProjectError


class InteractionOption(BaseModel):
    model_config = {'extra': 'forbid'}
    id: str = Field(min_length=1, max_length=80)
    label: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=500)


class InteractionRequest(BaseModel):
    model_config = {'extra': 'forbid', 'populate_by_name': True}
    question: str = Field(min_length=1, max_length=2000)
    options: list[InteractionOption] = Field(default_factory=list, max_length=5)
    allowFreeText: bool = True


REQUEST = TypeAdapter(InteractionRequest)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


@dataclass
class Interaction:
    id: str
    turnId: str
    messageId: str
    conversationId: str | None
    kind: str
    question: str
    options: list[dict]
    allowFreeText: bool
    status: str = 'pending'
    answer: dict | None = None
    createdAt: str = field(default_factory=_now)

    def payload(self) -> dict:
        return {
            'id': self.id,
            'turnId': self.turnId,
            'messageId': self.messageId,
            'conversationId': self.conversationId,
            'kind': self.kind,
            'question': self.question,
            'options': self.options,
            'allowFreeText': self.allowFreeText,
            'status': self.status,
            **({'answer': self.answer} if self.answer is not None else {}),
            'createdAt': self.createdAt,
        }


Persist = Callable[[Interaction], Awaitable[None]]
Emit = Callable[[dict], None]


class InteractionGate:
    """One turn's pending question; the host owns persistence and events."""

    def __init__(self, *, turn_id: UUID, conversation_id: UUID | str | None,
                 persist: Persist, emit: Emit,
                 wait: Callable[[], Awaitable[None]] | None = None,
                 resume: Callable[[], Awaitable[None]] | None = None):
        self.turn_id = turn_id
        self.conversation_id = str(conversation_id) if conversation_id is not None else None
        self.persist = persist
        self.emit = emit
        self.wait_for_user = wait
        self.resume_after_user = resume
        self.pending: dict[str, tuple[Interaction, asyncio.Future]] = {}
        self.answering: set[str] = set()
        self.answer_lock = asyncio.Lock()
        self.closed = False

    async def ask(self, call_id: str, arguments: dict) -> dict:
        if self.closed:
            raise ProjectError('本轮已结束，不能再等待用户输入。', 409)
        if self.pending:
            raise ProjectError('本轮已有一个等待中的用户输入。', 409)
        request = REQUEST.validate_python(arguments, strict=True)
        interaction = Interaction(
            id=str(uuid5(self.turn_id, f'interaction:{call_id}')),
            turnId=str(self.turn_id),
            messageId=str(uuid5(self.turn_id, 'assistant')),
            conversationId=self.conversation_id,
            kind='decision',
            question=request.question.strip(),
            options=[option.model_dump(exclude_none=True) for option in request.options],
            allowFreeText=request.allowFreeText,
        )
        if not interaction.question:
            raise ProjectError('ask_user 需要非空问题。', 422)
        if not interaction.options and not interaction.allowFreeText:
            raise ProjectError('ask_user 必须提供选项或允许自由回答。', 422)
        await self.persist(interaction)
        if self.closed:
            interaction.status = 'cancelled'
            await self.persist(interaction)
            raise ProjectError('本轮已结束，不能再等待用户输入。', 409)
        loop = asyncio.get_running_loop()
        future = loop.create_future()
        # Register before releasing the lease. The pending event is published
        # after the lease is released, but a close during that pause must still
        # have a future to cancel instead of leaving this call stranded.
        self.pending[interaction.id] = (interaction, future)
        try:
            if self.wait_for_user is not None:
                await self.wait_for_user()
            if future.cancelled():
                return await future
            self.emit({'type': 'interaction', 'interaction': interaction.payload()})
            return await future
        except asyncio.CancelledError:
            if interaction.status == 'pending':
                interaction.status = 'cancelled'
                await self.persist(interaction)
                self.emit({'type': 'interaction', 'interaction': interaction.payload()})
            raise
        finally:
            self.pending.pop(interaction.id, None)

    async def answer(self, interaction_id: str, answer: dict) -> bool:
        async with self.answer_lock:
            entry = self.pending.get(interaction_id)
            if self.closed or entry is None or entry[1].done() or interaction_id in self.answering:
                return False
            interaction, future = entry
            option_id = answer.get('optionId')
            text = (answer.get('text') or '').strip()
            if option_id is not None and option_id not in {option['id'] for option in interaction.options}:
                raise ProjectError('所选选项不属于本次询问。', 409)
            if not interaction.allowFreeText and not option_id:
                raise ProjectError('请选择一个选项。', 422)
            if not text and not option_id:
                raise ProjectError('请输入回答或选择选项。', 422)
            # Claim before the first await. Two tabs can submit the same answer
            # at once; the loser returns False (HTTP 409), not resume or persist.
            self.answering.add(interaction_id)
            try:
                if self.resume_after_user is not None:
                    await self.resume_after_user()
                if future.done():
                    return False
                interaction.status = 'answered'
                interaction.answer = answer
                await self.persist(interaction)
                self.emit({'type': 'interaction', 'interaction': interaction.payload()})
                self.pending.pop(interaction_id, None)
                if not future.done():
                    future.set_result(answer)
                return True
            except Exception:
                if interaction.status == 'answered':
                    interaction.status = 'pending'
                    interaction.answer = None
                raise
            finally:
                self.answering.discard(interaction_id)

    async def close(self) -> None:
        async with self.answer_lock:
            if self.closed:
                return
            self.closed = True
            for interaction, future in list(self.pending.values()):
                if future.done():
                    continue
                interaction.status = 'cancelled'
                await self.persist(interaction)
                self.emit({'type': 'interaction', 'interaction': interaction.payload()})
                future.cancel()
            self.pending.clear()
