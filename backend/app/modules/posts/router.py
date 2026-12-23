import uuid

from fastapi import APIRouter, Query, Response
from sqlalchemy import select

from app import live
from app.config import get_settings
from app.modules.accounts.deps import ConfirmedUser, CurrentUser, Session
from app.modules.posts import service
from app.modules.posts.models import Comment, Post
from app.modules.posts.schemas import (
    CommentIn,
    CreatedOut,
    MyPostOut,
    NewPostIn,
    PostOut,
    PostSettingsIn,
    SendIn,
    SentOut,
    SentPostOut,
    SentToOut,
    ShareIn,
    ShareOut,
    ThreadOut,
)
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(prefix="/v1", tags=["posts"])
DAY = 86_400


async def _post_changed(db: Session, post_id: uuid.UUID, *, author_too: bool = True) -> None:
    """Live nudges: people looking at its comments, and its author (their posts' likes and comments)."""
    await live.nudge(f"post:{post_id}", t="post", id=str(post_id))
    if author_too:
        author = await db.scalar(select(Post.author_id).where(Post.id == post_id))
        if author:
            await live.user_changed(author, "posts")


async def _comment_post(db: Session, comment_id: uuid.UUID) -> uuid.UUID | None:
    return await db.scalar(select(Comment.post_id).where(Comment.id == comment_id))


@router.get("/feed", response_model=list[PostOut])
async def feed(
    db: Session,
    user: CurrentUser,
    space: str | None = Query(default=None, max_length=40),
    muted: str = Query(default="", max_length=600),
    before: uuid.UUID | None = Query(default=None),
) -> list[PostOut]:
    """Newest first, from the open spaces you are in (or one of them). Muted spaces drop out of the mixed feed.

    Pages of 50: pass the last post's id as `before` to get the next, older page.
    """
    return await service.feed(db, user.id, space, [m for m in muted.split(",") if m][:20], before)


@router.get("/people/{person_id}/posts", response_model=list[PostOut])
async def person_posts(
    person_id: uuid.UUID,
    db: Session,
    user: CurrentUser,
    before: uuid.UUID | None = Query(default=None),
    space: str | None = Query(default=None, max_length=40),
) -> list[PostOut]:
    """Someone's posts for their profile: only from spaces you are in too, never ones they keep private, so
    a profile never shows a post to anyone who couldn't already see it. Newest first, pages of 50.
    `space` narrows it to one space you share."""
    return await service.feed(db, user.id, space, [], before, author=person_id)


@router.post("/posts", response_model=CreatedOut, status_code=201)
async def create_post(
    body: NewPostIn, db: Session, user: ConfirmedUser, redis: Cache
) -> CreatedOut:
    await ratelimit.enforce(redis, f"rl:posts:{user.id}", get_settings().posts_per_day, DAY)
    pid = await service.create(db, user.id, body)
    await live.nudge("feed", t="feed", space=body.space_id)
    return CreatedOut(id=pid)


@router.get("/posts/search", response_model=list[PostOut])
async def search(
    db: Session, user: CurrentUser, q: str = Query("", max_length=60)
) -> list[PostOut]:
    """Posts you can see, by their words."""
    return await service.search(db, user.id, q)


@router.get("/posts/{post_id}", response_model=PostOut)
async def get_post(post_id: uuid.UUID, db: Session, user: CurrentUser) -> PostOut:
    return await service.get(db, user.id, post_id)


@router.put("/posts/{post_id}/heart", status_code=204)
async def heart(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_heart(db, user.id, post_id, True)
    await _post_changed(db, post_id)
    return Response(status_code=204)


@router.put("/comments/{comment_id}/heart", status_code=204)
async def comment_heart(comment_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_comment_heart(db, user.id, comment_id, True)
    if pid := await _comment_post(db, comment_id):
        await _post_changed(db, pid, author_too=False)
    return Response(status_code=204)


@router.delete("/comments/{comment_id}/heart", status_code=204)
async def comment_unheart(comment_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_comment_heart(db, user.id, comment_id, False)
    if pid := await _comment_post(db, comment_id):
        await _post_changed(db, pid, author_too=False)
    return Response(status_code=204)


@router.delete("/posts/{post_id}/heart", status_code=204)
async def unheart(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_heart(db, user.id, post_id, False)
    await _post_changed(db, post_id)
    return Response(status_code=204)


@router.get("/posts/{post_id}/comments", response_model=ThreadOut)
async def comments(post_id: uuid.UUID, db: Session, user: CurrentUser) -> ThreadOut:
    return ThreadOut(comments=await service.comments(db, user.id, post_id))


@router.post("/posts/{post_id}/comments", response_model=CreatedOut, status_code=201)
async def add_comment(
    post_id: uuid.UUID, body: CommentIn, db: Session, user: ConfirmedUser, redis: Cache
) -> CreatedOut:
    await ratelimit.enforce(redis, f"rl:comments:{user.id}", get_settings().comments_per_day, DAY)
    cid = await service.add_comment(db, user.id, post_id, body)
    await _post_changed(db, post_id)
    return CreatedOut(id=cid)


@router.put("/posts/{post_id}/keep", status_code=204)
async def keep(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """Keep a post to come back to. Private: nobody is told."""
    await service.set_keep(db, user.id, post_id, True)
    return Response(status_code=204)


@router.delete("/posts/{post_id}/keep", status_code=204)
async def let_go(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_keep(db, user.id, post_id, False)
    return Response(status_code=204)


@router.get("/me/kept", response_model=list[PostOut])
async def kept(db: Session, user: CurrentUser) -> list[PostOut]:
    """The posts you kept, newest kept first."""
    return await service.kept(db, user.id)


@router.get("/me/posts", response_model=list[MyPostOut])
async def my_posts(db: Session, user: CurrentUser) -> list[MyPostOut]:
    """Your posts, with who liked them. Only you ever get this list."""
    return await service.my_posts(db, user.id)


@router.post("/me/posts/{post_id}/seen", status_code=204)
async def seen(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.mark_seen(db, user.id, post_id)
    return Response(status_code=204)


@router.patch("/me/posts/{post_id}", status_code=204)
async def update_post(
    post_id: uuid.UUID, body: PostSettingsIn, db: Session, user: CurrentUser
) -> Response:
    """Your post's switches: private, comments off, others may share it."""
    await service.update(db, user.id, post_id, body)
    await _post_changed(db, post_id, author_too=False)
    return Response(status_code=204)


@router.post("/posts/{post_id}/share", response_model=ShareOut)
async def share(
    post_id: uuid.UUID, body: ShareIn, db: Session, user: ConfirmedUser, redis: Cache
) -> ShareOut:
    """Share a post outside Niamind: its link and picture. Anyone who can see it, unless its author said no."""
    await ratelimit.enforce(redis, f"rl:shares:{user.id}", 200, DAY)
    out = await service.share(db, user.id, post_id, body)
    await _post_changed(db, post_id, author_too=False)
    return out


@router.post("/posts/{post_id}/send", status_code=204)
async def send(
    post_id: uuid.UUID, body: SendIn, db: Session, user: ConfirmedUser, redis: Cache
) -> Response:
    """Send a post to friends in your circle. The same post reaches the same friend once."""
    await ratelimit.enforce(redis, f"rl:sends:{user.id}", 60, DAY)
    for person_id in await service.send(db, user.id, post_id, body):
        await live.user_changed(person_id, "circle")
    return Response(status_code=204)


@router.get("/posts/{post_id}/sent", response_model=SentToOut)
async def sent_by_me(post_id: uuid.UUID, db: Session, user: CurrentUser) -> SentToOut:
    """The friends you already sent this post to."""
    return SentToOut(people=await service.sent_by_me(db, user.id, post_id))


@router.get("/me/sent", response_model=list[SentOut])
async def waiting(db: Session, user: CurrentUser) -> list[SentOut]:
    """Posts friends sent you that you haven't opened yet."""
    return await service.waiting(db, user.id)


@router.get("/me/sent/{send_id}", response_model=SentPostOut)
async def open_sent(send_id: uuid.UUID, db: Session, user: CurrentUser) -> SentPostOut:
    return await service.open_sent(db, user.id, send_id)


@router.post("/me/sent/{send_id}/opened", status_code=204)
async def mark_opened(send_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.mark_opened(db, user.id, send_id)
    return Response(status_code=204)


@router.delete("/me/posts/{post_id}/share", status_code=204)
async def stop_sharing(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """Take your post's shared page down, whoever shared it."""
    await service.stop_sharing(db, user.id, post_id)
    await _post_changed(db, post_id, author_too=False)
    return Response(status_code=204)


@router.delete("/comments/{comment_id}", status_code=204)
async def remove_comment(comment_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """Take a comment down: the one who wrote it, or the post's author."""
    pid = await service.remove_comment(db, user.id, comment_id)
    await _post_changed(db, pid)
    return Response(status_code=204)


@router.delete("/me/posts/{post_id}", status_code=204)
async def remove(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    space = await db.scalar(
        select(Post.space_id).where(Post.id == post_id, Post.author_id == user.id)
    )
    await service.remove(db, user.id, post_id)
    if space:
        await live.nudge("feed", t="feed", space=None)  # the app refreshes whichever feed it shows
    return Response(status_code=204)
