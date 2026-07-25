from __future__ import annotations

from starfish.rtc_types import new_negotiation_state


class TestNegotiationState:
    def test_initiator_is_impolite(self):
        neg = new_negotiation_state(True)
        assert neg.polite is False

    def test_answerer_is_polite(self):
        neg = new_negotiation_state(False)
        assert neg.polite is True

    def test_defaults_are_clear(self):
        neg = new_negotiation_state(True)
        assert neg.making_offer is False
        assert neg.ignore_offer is False
        assert neg.is_setting_remote_answer_pending is False
