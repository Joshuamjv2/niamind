from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.config import get_settings
from app.modules.accounts.deps import Session, StaffUser
from app.modules.limits import service
from app.modules.spaces import gathering

router = APIRouter(prefix="/v1/admin/limits", tags=["admin"])


class LimitOut(BaseModel):
    key: str
    label: str
    hint: str
    value: int
    default: int
    min: int
    max: int


class LimitsIn(BaseModel):
    values: dict[str, int] = Field(max_length=20)


async def _out(db: Session) -> list[LimitOut]:
    values = await service.all_values(db)
    s = get_settings()
    return [
        LimitOut(
            key=lim.key,
            label=lim.label,
            hint=lim.hint,
            value=values[lim.key],
            default=lim.default(s),
            min=lim.low,
            max=lim.high,
        )
        for lim in service.LIMITS.values()
    ]


@router.get("", response_model=list[LimitOut])
async def limits(db: Session, _: StaffUser) -> list[LimitOut]:
    """The numbers the team can change, with their safe ranges. 404 for anyone not on the team."""
    return await _out(db)


@router.put("", response_model=list[LimitOut])
async def change(body: LimitsIn, db: Session, user: StaffUser) -> list[LimitOut]:
    """Change some of them. They apply at once. `out_of_range`, `unknown_limit`."""
    await service.set_values(db, user, body.values)
    if "space_people" in body.values:  # some may have enough people now
        await gathering.settle(db)
    return await _out(db)
