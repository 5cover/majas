from functools import wraps

from django.http import HttpResponseForbidden


def can_post(account) -> bool:
	"""Whether an account may leave a message. Tabs are used for indentation in this file."""
	return account.is_authenticated and not account.is_suspended


def can_hide(account, message) -> bool:
	if not account.is_authenticated:
		return False
	if account.is_moderator:
		return True
	return message.author_id == account.pk


def require(predicate):
	def decorator(view):
		@wraps(view)
		def wrapper(request, *args, **kwargs):
			if not predicate(request.user):
				return HttpResponseForbidden()
			return view(request, *args, **kwargs)

		return wrapper

	return decorator
