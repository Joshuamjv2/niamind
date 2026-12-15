import uuid

from fastapi import APIRouter, Query, Response

from app.config import get_settings
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.posts import service
from app.modules.posts.schemas import (
    CommentIn,
    CreatedOut,
    MyPostOut,
    NewPostIn,
    PostOut,
    PrivacyIn,
    ThreadOut,
)
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(prefix="/v1", tags=["posts"])
DAY = 86_400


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


@router.post("/posts", response_model=CreatedOut, status_code=201)
async def create_post(body: NewPostIn, db: Session, user: CurrentUser, redis: Cache) -> CreatedOut:
    await ratelimit.enforce(redis, f"rl:posts:{user.id}", get_settings().posts_per_day, DAY)
    return CreatedOut(id=await service.create(db, user.id, body))


@router.get("/posts/{post_id}", response_model=PostOut)
async def get_post(post_id: uuid.UUID, db: Session, user: CurrentUser) -> PostOut:
    return await service.get(db, user.id, post_id)


@router.put("/posts/{post_id}/heart", status_code=204)
async def heart(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_heart(db, user.id, post_id, True)
    return Response(status_code=204)


@router.put("/comments/{comment_id}/heart", status_code=204)
async def comment_heart(comment_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_comment_heart(db, user.id, comment_id, True)
    return Response(status_code=204)


@router.delete("/comments/{comment_id}/heart", status_code=204)
async def comment_unheart(comment_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_comment_heart(db, user.id, comment_id, False)
    return Response(status_code=204)


@router.delete("/posts/{post_id}/heart", status_code=204)
async def unheart(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_heart(db, user.id, post_id, False)
    return Response(status_code=204)


@router.get("/posts/{post_id}/comments", response_model=ThreadOut)
async def comments(post_id: uuid.UUID, db: Session, user: CurrentUser) -> ThreadOut:
    return ThreadOut(comments=await service.comments(db, user.id, post_id))


@router.post("/posts/{post_id}/comments", response_model=CreatedOut, status_code=201)
async def add_comment(
    post_id: uuid.UUID, body: CommentIn, db: Session, user: CurrentUser, redis: Cache
) -> CreatedOut:
    await ratelimit.enforce(redis, f"rl:comments:{user.id}", get_settings().comments_per_day, DAY)
    return CreatedOut(id=await service.add_comment(db, user.id, post_id, body))


@router.get("/me/posts", response_model=list[MyPostOut])
async def my_posts(db: Session, user: CurrentUser) -> list[MyPostOut]:
    """Your posts, with who liked them. Only you ever get this list."""
    return await service.my_posts(db, user.id)


@router.post("/me/posts/{post_id}/seen", status_code=204)
async def seen(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.mark_seen(db, user.id, post_id)
    return Response(status_code=204)


@router.patch("/me/posts/{post_id}", status_code=204)
async def set_private(
    post_id: uuid.UUID, body: PrivacyIn, db: Session, user: CurrentUser
) -> Response:
    await service.set_private(db, user.id, post_id, body.private)
    return Response(status_code=204)


@router.delete("/me/posts/{post_id}", status_code=204)
async def remove(post_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.remove(db, user.id, post_id)
    return Response(status_code=204)
