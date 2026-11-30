"""OMP (oh-my-pi) harness: JSONL events and the native omp CLI."""
import asyncio
import json

from opendirector.agent.process import terminate
from opendirector.domain.projects import ProjectError


# OMP exposes the same read/bash/write/edit tool family as Pi.
TOOLS = 'read,bash,write,edit'
THINKING = ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')

APPENDIX = (
    'Video creation work belongs to the OpenDirector project: change it only through the '
    'opendirector command on PATH, never by editing project storage directly. '
    'Pass --operation-id to every command that changes project content. '
    'Use the inherited OpenDirector CLI for project reads and writes. '
    'When a decision or authorization is needed, run opendirector ask-user and wait for the answer.'
)


def command(binary: str, *, session_dir, system: str, model: str | None = None) -> list[str]:
    session_dir.mkdir(parents=True, exist_ok=True)
    args = [binary, '--mode', 'json', '--print', '--auto-approve',
            '--tools', TOOLS, '--session-dir', str(session_dir),
            '--no-title', '--append-system-prompt', system + '\n\n' + APPENDIX]
    if model:
        args += ['--model', model]
    return args


async def _run(binary: str, args: list[str], timeout: float) -> tuple[int, str]:
    process = await asyncio.create_subprocess_exec(
        binary, *args, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL, start_new_session=True)
    try:
        output, _ = await asyncio.wait_for(process.communicate(), timeout)
        return process.returncode, output.decode('utf-8', 'replace')
    finally:
        await terminate(process, group=True)


async def model_choices(binary: str) -> list[dict]:
    try:
        code, output = await _run(binary, ['models', '--json'], 30)
        if code:
            raise ProjectError('读取 OMP 模型列表失败，请检查本机 omp 配置。', 503)
        rows = json.loads(output).get('models')
        if not isinstance(rows, list):
            raise ValueError('missing models')
        choices = []
        for row in rows:
            if not isinstance(row, dict) or not row.get('selector'):
                continue
            thinking = [item for item in row.get('thinking') or []
                        if item in {'low', 'medium', 'high', 'xhigh', 'max'}]
            choices.append({'id': row['selector'],
                            'label': row.get('name') or row['selector'],
                            'efforts': thinking,
                            'isDefault': bool(row.get('isDefault'))})
        return choices
    except (OSError, TimeoutError, ValueError, KeyError, TypeError) as error:
        raise ProjectError('无法读取 OMP 模型列表，请检查本机 OMP 配置。', 503) from error


async def readiness(binary: str) -> str:
    try:
        code, _ = await _run(binary, ['--version'], 10)
        if code:
            return 'unknown'
        code, output = await _run(binary, ['models', '--json'], 30)
        if code:
            return 'needs_configuration'
        rows = json.loads(output).get('models')
        return 'ready' if isinstance(rows, list) and rows else 'needs_configuration'
    except (OSError, TimeoutError, ValueError, TypeError):
        return 'unknown'
