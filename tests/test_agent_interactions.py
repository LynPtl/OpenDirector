import asyncio
from uuid import uuid4

import pytest

from opendirector.agent.context import RunContext
from opendirector.agent.gateway import ToolGateway
from opendirector.agent.interactions import InteractionGate
from opendirector.domain.projects import ProjectError


pytestmark = pytest.mark.cpu


@pytest.fixture
def anyio_backend():
    return 'asyncio'


def run_context(tmp_path, gate):
    return RunContext(runtime='codex', project_id=uuid4(), turn_id=gate.turn_id, session=str(uuid4()),
        directory=tmp_path, config=None, messages=[], selected_skills=[], interactions=gate)


@pytest.mark.anyio
async def test_ask_user_waits_for_the_authoritative_answer(tmp_path):
    persisted, events = [], []
    async def persist(interaction):
        persisted.append(interaction.payload())
    gate = InteractionGate(turn_id=uuid4(), conversation_id=uuid4(), persist=persist, emit=events.append)
    gateway = ToolGateway(object(), run_context(tmp_path, gate))
    task = asyncio.create_task(gateway.call('call-1', 'ask_user', {
        'question': 'Which direction?',
        'options': [{'id': 'warm', 'label': 'Warm'}, {'id': 'cool', 'label': 'Cool'}],
        'allowFreeText': False,
    }))
    while not events:
        await asyncio.sleep(0)
    interaction_id = next(iter(gate.pending))
    assert persisted[-1]['status'] == 'pending'
    assert events[-1]['type'] == 'interaction'
    assert events[-1]['interaction']['question'] == 'Which direction?'
    assert await gate.answer(interaction_id, {'optionId': 'warm'}) is True
    result = await task
    assert result.error is None
    assert result.value == {'optionId': 'warm'}
    assert persisted[-1]['status'] == 'answered'
    assert events[-1]['interaction']['status'] == 'answered'


@pytest.mark.anyio
async def test_an_answer_must_match_the_authoritative_options(tmp_path):
    persisted = []
    async def persist(interaction):
        persisted.append(interaction.payload())
    gate = InteractionGate(turn_id=uuid4(), conversation_id=None, persist=persist, emit=lambda event: None)
    task = asyncio.create_task(gate.ask('call-1', {
        'question': 'Pick one',
        'options': [{'id': 'warm', 'label': 'Warm'}],
        'allowFreeText': False,
    }))
    while not persisted or not gate.pending:
        await asyncio.sleep(0)
    interaction_id = next(iter(gate.pending))
    with pytest.raises(ProjectError):
        await gate.answer(interaction_id, {'optionId': 'missing'})
    with pytest.raises(ProjectError):
        await gate.answer(interaction_id, {'text': 'free text'})
    assert await gate.answer(interaction_id, {'optionId': 'warm'}) is True
    await task


@pytest.mark.anyio
async def test_closing_a_turn_cancels_an_unanswered_interaction(tmp_path):
    persisted, events = [], []
    async def persist(interaction):
        persisted.append(interaction.payload())
    gate = InteractionGate(turn_id=uuid4(), conversation_id=None, persist=persist, emit=events.append)
    task = asyncio.create_task(gate.ask('call-1', {'question': 'Continue?'}))
    while not events:
        await asyncio.sleep(0)
    await gate.close()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert persisted[-1]['status'] == 'cancelled'
    assert events[-1]['interaction']['status'] == 'cancelled'


@pytest.mark.anyio
async def test_concurrent_answers_claim_the_question_once():
    persisted, events, resumes = [], [], []
    entered, release = asyncio.Event(), asyncio.Event()
    async def persist(interaction):
        persisted.append(interaction.payload())
    async def resume():
        resumes.append('resume')
        entered.set()
        await release.wait()
    gate = InteractionGate(turn_id=uuid4(), conversation_id=None, persist=persist,
        emit=events.append, resume=resume)
    task = asyncio.create_task(gate.ask('call-1', {'question': 'Continue?'}))
    while not events:
        await asyncio.sleep(0)
    interaction_id = next(iter(gate.pending))
    first = asyncio.create_task(gate.answer(interaction_id, {'text': 'first'}))
    await entered.wait()
    second = asyncio.create_task(gate.answer(interaction_id, {'text': 'second'}))
    release.set()
    assert (await first, await second) == (True, False)
    assert (await task)['text'] == 'first'
    assert resumes == ['resume']
    assert [item['status'] for item in persisted] == ['pending', 'answered']
    assert [event['interaction']['status'] for event in events] == ['pending', 'answered']


@pytest.mark.anyio
async def test_a_pending_interaction_releases_and_reacquires_the_turn_lease(tmp_path):
    persisted, steps = [], []
    async def persist(interaction):
        persisted.append(interaction.payload())
    async def wait():
        steps.append('pause')
    async def resume():
        steps.append('resume')
    gate = InteractionGate(turn_id=uuid4(), conversation_id=None, persist=persist,
        emit=lambda event: None, wait=wait, resume=resume)
    task = asyncio.create_task(gate.ask('call-1', {'question': 'Continue?'}))
    while not steps:
        await asyncio.sleep(0)
    while not gate.pending:
        await asyncio.sleep(0)
    assert steps == ['pause']
    assert await gate.answer(next(iter(gate.pending)), {'text': 'Yes'}) is True
    assert steps == ['pause', 'resume']
    assert (await task)['text'] == 'Yes'


@pytest.mark.anyio
async def test_closing_during_pause_cancels_the_pending_question():
    persisted, events, steps = [], [], []
    release = asyncio.Event()
    async def persist(interaction):
        persisted.append(interaction.payload())
    async def wait():
        steps.append('pause')
        await release.wait()
    gate = InteractionGate(turn_id=uuid4(), conversation_id=None, persist=persist,
        emit=events.append, wait=wait)
    task = asyncio.create_task(gate.ask('call-1', {'question': 'Continue?'}))
    while not steps:
        await asyncio.sleep(0)
    await gate.close()
    release.set()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert persisted[-1]['status'] == 'cancelled'
    assert [event['interaction']['status'] for event in events] == ['cancelled']


@pytest.mark.anyio
async def test_close_waits_for_an_in_flight_answer():
    persisted, events, entered = [], [], asyncio.Event()
    release = asyncio.Event()
    async def persist(interaction):
        persisted.append(interaction.payload())
    async def resume():
        entered.set()
        await release.wait()
    gate = InteractionGate(turn_id=uuid4(), conversation_id=None, persist=persist,
        emit=events.append, resume=resume)
    task = asyncio.create_task(gate.ask('call-1', {'question': 'Continue?'}))
    while not events:
        await asyncio.sleep(0)
    interaction_id = next(iter(gate.pending))
    answer = asyncio.create_task(gate.answer(interaction_id, {'text': 'Yes'}))
    await entered.wait()
    closed = asyncio.create_task(gate.close())
    await asyncio.sleep(0)
    assert not closed.done()
    release.set()
    assert await answer is True
    await closed
    assert [item['status'] for item in persisted] == ['pending', 'answered']
    assert [event['interaction']['status'] for event in events] == ['pending', 'answered']


@pytest.mark.anyio
async def test_interaction_event_waits_for_the_paused_lease(tmp_path):
    persisted, steps, events = [], [], []
    release = asyncio.Event()
    async def persist(interaction):
        persisted.append(interaction.payload())
    async def wait():
        steps.append('pause')
        await release.wait()
    async def resume():
        steps.append('resume')
    gate = InteractionGate(turn_id=uuid4(), conversation_id=None, persist=persist,
        emit=events.append, wait=wait, resume=resume)
    task = asyncio.create_task(gate.ask('call-1', {'question': 'Continue?'}))
    while not steps:
        await asyncio.sleep(0)
    assert events == []
    release.set()
    while not events:
        await asyncio.sleep(0)
    assert steps == ['pause']
    assert await gate.answer(next(iter(gate.pending)), {'text': 'Yes'}) is True
    assert steps == ['pause', 'resume']
    assert (await task)['text'] == 'Yes'


@pytest.mark.anyio
async def test_cli_bridge_exposes_ask_user_to_shell_harnesses(tmp_path):
    import json
    from opendirector.agent import cli_transport

    gate = InteractionGate(turn_id=uuid4(), conversation_id=None,
        persist=lambda interaction: asyncio.sleep(0), emit=lambda event: None)
    gateway = ToolGateway(object(), run_context(tmp_path, gate))
    queue, pending = asyncio.Queue(), set()
    endpoint = str(tmp_path / 'cli.sock')
    server, _ = await cli_transport.start_server(gateway, queue, endpoint, pending)
    writer = None
    try:
        reader, writer = await asyncio.open_unix_connection(endpoint)
        writer.write((json.dumps({
            'id': 'cli-call', 'cliCommand': 'opendirector ask-user',
            'projectId': str(gateway.run.project_id), 'name': 'ask_user',
            'arguments': {'question': 'Which?', 'options': [{'id': 'warm', 'label': 'Warm'}],
                          'allowFreeText': False},
        }) + '\n').encode())
        await writer.drain()
        event = await asyncio.wait_for(queue.get(), 2)
        assert event['name'] == 'opendirector ask-user'
        while not gate.pending:
            await asyncio.sleep(0)
        assert await gate.answer(next(iter(gate.pending)), {'optionId': 'warm'}) is True
        response = json.loads(await asyncio.wait_for(reader.readline(), 2))
        assert response['value'] == {'optionId': 'warm'}
    finally:
        if writer is not None:
            writer.close()
            await writer.wait_closed()
        server.close()
        await server.wait_closed()
        await gateway.close()
