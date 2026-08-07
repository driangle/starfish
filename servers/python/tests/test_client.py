import json

import pytest

from starfish_server.client import validate_frame


def test_validate_frame_accepts_numeric_exec_at():
    frame, error_code, reply_to = validate_frame(
        json.dumps(
            {
                "header": {
                    "id": "msg_1",
                    "resource": "heartbeat",
                    "method": "ping",
                    "kind": "request",
                    "execAt": 1783440002000,
                }
            }
        )
    )

    assert frame is not None
    assert error_code == ""
    assert reply_to == ""


@pytest.mark.parametrize("exec_at", ["1783440002000", True, None, {}])
def test_validate_frame_rejects_non_numeric_exec_at(exec_at):
    frame, error_code, reply_to = validate_frame(
        json.dumps(
            {
                "header": {
                    "id": "msg_1",
                    "resource": "heartbeat",
                    "method": "ping",
                    "kind": "request",
                    "execAt": exec_at,
                }
            }
        )
    )

    assert frame is None
    assert error_code == "protocol.invalid_frame"
    assert reply_to == "msg_1"
