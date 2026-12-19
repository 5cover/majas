from django.contrib.auth.models import AbstractUser
from django.db import models


class Account(AbstractUser):
    """A visitor who can sign the guestbook.

    Identity is the username; the display name is what other visitors see.
    """

    display_name = models.CharField(max_length=80, blank=True)
    is_moderator = models.BooleanField(default=False, help_text="Moderators may hide any message, including messages from other moderators.")
    suspended_until = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["username"]
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(display_name__startswith=" "),
                name="display_name_not_padded",
            ),
        ]

    def __str__(self) -> str:
        return self.display_name or self.username

    @property
    def is_suspended(self) -> bool:
        from django.utils import timezone

        return self.suspended_until is not None and self.suspended_until > timezone.now()
