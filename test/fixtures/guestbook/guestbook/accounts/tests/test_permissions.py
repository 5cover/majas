from types import SimpleNamespace

from django.test import SimpleTestCase

from guestbook.accounts.permissions import can_hide, can_post


def account(**fields):
    defaults = {"is_authenticated": True, "is_suspended": False, "is_moderator": False, "pk": 1}
    return SimpleNamespace(**{**defaults, **fields})


class PermissionTests(SimpleTestCase):
    def test_suspended_accounts_cannot_post(self):
        self.assertFalse(can_post(account(is_suspended=True)))

    def test_authors_hide_their_own_messages(self):
        message = SimpleNamespace(author_id=1)
        self.assertTrue(can_hide(account(), message))
        self.assertFalse(can_hide(account(pk=2), message))
        self.assertTrue(can_hide(account(pk=2, is_moderator=True), message))
