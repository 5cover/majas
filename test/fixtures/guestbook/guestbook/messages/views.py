from django.shortcuts import get_object_or_404, redirect
from django.views.generic import ListView

from guestbook.accounts.permissions import can_hide, can_post, require

from .models import Message


class MessageListView(ListView):
    queryset = Message.objects.filter(hidden=False).select_related("author")
    paginate_by = 20


@require(can_post)
def post(request):
    Message.objects.create(author=request.user, body=request.POST["body"])
    return redirect("messages:list")


def hide(request, pk):
    message = get_object_or_404(Message, pk=pk)
    if can_hide(request.user, message):
        message.hidden = True
        message.save(update_fields=["hidden"])
    return redirect("messages:list")
