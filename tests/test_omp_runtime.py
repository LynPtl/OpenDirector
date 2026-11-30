import json

import pytest

from opendirector.agent import omp


pytestmark = pytest.mark.cpu


def test_omp_command_isolates_the_turn_and_forwards_the_model(tmp_path):
    args = omp.command('/usr/bin/omp', session_dir=tmp_path / 'sessions', system='SYSTEM', model='deepseek/deepseek-flash')
    assert args[:5] == ['/usr/bin/omp', '--mode', 'json', '--print', '--auto-approve']
    assert '--tools' in args and args[args.index('--tools') + 1] == 'read,bash,write,edit'
    assert '--session-dir' in args
    assert '--no-title' in args
    assert args[args.index('--append-system-prompt') + 1].startswith('SYSTEM')
    assert args[args.index('--model') + 1] == 'deepseek/deepseek-flash'
    assert (tmp_path / 'sessions').is_dir()


@pytest.mark.anyio
async def test_omp_model_catalog_uses_provider_selectors(monkeypatch):
    async def run(binary, args, timeout):
        assert args == ['models', '--json']
        return 0, json.dumps({'models': [
            {'provider': 'deepseek', 'id': 'deepseek-flash', 'selector': 'deepseek/deepseek-flash',
             'name': 'DeepSeek-V4.1-Flash', 'thinking': ['low', 'max', 'unexpected']},
            {'provider': 'openai', 'id': 'gpt-5', 'selector': 'openai/gpt-5', 'name': 'GPT-5'},
        ]})
    monkeypatch.setattr(omp, '_run', run)
    rows = await omp.model_choices('/usr/bin/omp')
    assert rows == [
        {'id': 'deepseek/deepseek-flash', 'label': 'DeepSeek-V4.1-Flash',
         'efforts': ['low', 'max'], 'isDefault': False},
        {'id': 'openai/gpt-5', 'label': 'GPT-5', 'efforts': [], 'isDefault': False},
    ]


@pytest.mark.anyio
async def test_omp_readiness_requires_a_model_catalog(monkeypatch):
    async def missing(binary, args, timeout):
        return 1, ''
    monkeypatch.setattr(omp, '_run', missing)
    assert await omp.readiness('/usr/bin/omp') == 'unknown'

    async def empty(binary, args, timeout):
        return (0, 'omp v19.3.0') if args == ['--version'] else (0, '{"models": []}')
    monkeypatch.setattr(omp, '_run', empty)
    assert await omp.readiness('/usr/bin/omp') == 'needs_configuration'

    async def ready(binary, args, timeout):
        return (0, 'omp v19.3.0') if args == ['--version'] else (0, '{"models": [{"selector": "deepseek/deepseek-flash"}]}')
    monkeypatch.setattr(omp, '_run', ready)
    assert await omp.readiness('/usr/bin/omp') == 'ready'


@pytest.mark.skipif(__import__('os').environ.get('OPENDIRECTOR_REAL_OMP') != '1',
    reason='Set OPENDIRECTOR_REAL_OMP=1 to run the real OMP + configured DeepSeek regression')
def test_real_omp_deepseek_waits_for_ask_user(tmp_path):
    import time
    from concurrent.futures import ThreadPoolExecutor
    from pathlib import Path
    from uuid import uuid4

    from fastapi.testclient import TestClient
    from opendirector.infrastructure.local_projects import LocalProjects
    from opendirector_api.main import create_app

    with TestClient(create_app(LocalProjects(tmp_path)), headers={
            'X-OpenDirector-Request': '1', 'X-OpenDirector-Session': str(uuid4())}) as client:
        pid = str(uuid4())
        path = f'/api/creation/projects/{pid}'
        assert client.post(path + '/commands', json={'type': 'project.create', 'projectId': pid,
            'commandId': str(uuid4()), 'payload': {'name': 'OMP real ask-user'}}).status_code == 200
        assert client.post(path + '/open').status_code == 200
        turn = {'id': str(uuid4()), 'runtime': 'omp', 'text':
            "Use the bash tool to run exactly this command and wait for it: "
            "opendirector ask-user 'Which direction?' --option warm=Warm --option cool=Cool. "
            "After it returns, reply with exactly: OMP_ASK_DONE"}
        with ThreadPoolExecutor() as pool:
            pending = pool.submit(client.post, path + '/assistant/turns', json=turn)
            deadline = time.monotonic() + 60
            interaction = None
            while time.monotonic() < deadline:
                saved = client.get(path + '/assistant').json()
                message = saved['messages'][-1] if saved['messages'] else {}
                interaction = message.get('interaction')
                if message.get('status') == 'awaiting_decision' and interaction:
                    break
                time.sleep(.1)
            assert interaction and interaction['status'] == 'pending', message
            answer = client.post(path + f"/assistant/interactions/{interaction['id']}/answer",
                json={'optionId': 'warm'})
            assert answer.status_code == 200, answer.text
            response = pending.result()
        events = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith('data: ')]
        assert events[-1]['error'] is None, events[-1]
        assert 'OMP_ASK_DONE' in events[-1]['conversation']['messages'][-1]['text']
