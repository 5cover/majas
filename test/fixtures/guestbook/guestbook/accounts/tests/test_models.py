from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from guestbook.accounts.models import Account


class AccountTests(TestCase):
    def test_display_name_falls_back_to_username(self):
        account = Account(username="ada")
        self.assertEqual(str(account), "ada")

    def test_suspension_ends(self):
        account = Account(username="ada", suspended_until=timezone.now() - timedelta(seconds=1))
        self.assertFalse(account.is_suspended)
