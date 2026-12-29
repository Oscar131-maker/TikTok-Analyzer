"""Apify integration: run clockworks/tiktok-scraper for profiles and videos.

Profile runs use `profiles` + `profileScrapeSections=["videos"]` which returns
the profile's video feed sorted by `profileSorting` ("latest" = newest first).
Direct-URL runs use `postURLs` (one result per URL).

When media download is requested, the charged add-ons (shouldDownloadVideos,
shouldDownloadCovers, shouldDownloadSlideshowImages, shouldDownloadAvatars)
make the actor store the binaries in its key-value store and expose
non-expiring api.apify.com record links in `mediaUrls`, `covers` and
`slideshowImageLinks` — the downloader later pulls them locally. Without the
add-ons the only video/cover URLs are short-lived TikTok CDN links that
expire within hours.

Comments come from the separate clockworks/tiktok-comments-scraper actor.

apify-client v3: actor.start() returns a `Run` pydantic object, not a dict.
"""
import json
import re
from datetime import datetime, timezone

from apify_client import ApifyClient

from . import db
from .config import APIFY_API_TOKEN, APIFY_CU_PRICE_USD
from .logs import log

ACTOR_ID = "clockworks/tiktok-scraper"
COMMENTS_ACTOR_ID = "clockworks/tiktok-comments-scraper"


class ApifyError(Exception):
    pass


def normalize_profile_url(raw: str) -> str:
    """Accept a username, @handle, or TikTok profile URL → profile URL."""
    raw = raw.strip().rstrip("/")
    if "tiktok.com" in raw:
        return raw
    username = raw.lstrip("@")
    return f"https://www.tiktok.com/@{username}"


def username_from_url(url: str) -> str:
    m = re.search(r"tiktok\.com/@([A-Za-z0-9._-]+)", url)
    if m:
        return m.group(1)
    return url.rstrip("/").split("/")[-1].lstrip("@")


def _run_usage(run) -> dict:
    """Extract usage + billed USD from an apify-client Run (pydantic or dict)."""
    if isinstance(run, dict):
        usage = dict(run.get("usage") or {})
        usd = run.get("usageTotalUsd") or usage.get("USAGE_TOTAL_USD")
        run_id = run.get("id")
    else:
        usage = dict(getattr(run, "usage", None) or {})
        usd = (getattr(run, "usage_total_usd", None)
               or getattr(run, "usageTotalUsd", None)
               or usage.get("USAGE_TOTAL_USD"))
        run_id = getattr(run, "id", None)
    return {"usage": usage, "usd": usd, "run_id": run_id}


def _record_run_cost(run, operation: str, actor_id: str = ACTOR_ID, *,
                     profile_username: str | None = None,
                     post_id: str | None = None,
                     job_id: str | None = None,
                     items: int | None = None) -> None:
    """Persist the real/estimated USD cost of a finished actor run.

    Never raises: cost logging must not break a scrape.
    """
    try:
        info = _run_usage(run)
        usage, usd = info["usage"], info["usd"]
        cu = usage.get("ACTOR_COMPUTE_UNITS")
        estimated = 0
        if usd is None:
            estimated = 1
            usd = float(cu) * APIFY_CU_PRICE_USD if cu is not None else None
        db.record_cost(
            "apify", actor_id, operation,
            profile_username=profile_username, post_id=post_id, job_id=job_id,
            units=float(cu) if cu is not None else None,
            unit_kind="compute_units", items=items,
            cost_usd=float(usd) if usd is not None else None,
            estimated=estimated,
            detail=json.dumps({"run_id": info["run_id"], "usage": usage}),
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        if usd is not None:
            tag = "est." if estimated else ""
            log("info", "scrape", f"Coste run: ${usd:.4f} {tag}"
                + (f" ({cu:.4f} CU)" if cu is not None else ""), job_id)
    except Exception:  # noqa: BLE001
        pass


def _dataset_items(client: ApifyClient, run, job_id: str | None = None) -> list[dict]:
    """Iterate all items of the run's default dataset (Run object or dict)."""
    dataset_id = getattr(run, "default_dataset_id", None) or (
        run.get("defaultDatasetId") if isinstance(run, dict) else None
    )
    if not dataset_id:
        raise ApifyError("Actor run returned no default dataset id")
    log("info", "scrape", f"Leyendo dataset {dataset_id}…", job_id)
    return list(client.dataset(dataset_id).iterate_items())


def _run_ids(run) -> tuple[str | None, str | None]:
    """(run_id, default_dataset_id) from a Run object or dict."""
    if isinstance(run, dict):
        return run.get("id"), run.get("defaultDatasetId")
    return getattr(run, "id", None), getattr(run, "default_dataset_id", None)


def _call_actor(client: ApifyClient, run_input: dict,
                actor_id: str = ACTOR_ID,
                job_id: str | None = None):
    """Start the actor, persist run/dataset ids to the job row BEFORE waiting,
    then block until finish.

    If the server dies while waiting, the run_id + dataset_id stay on the job
    row — the already-paid dataset can be harvested via /api/jobs/{id}/recover
    instead of paying for a second run."""
    run = client.actor(actor_id).start(run_input=run_input)
    run_id, dataset_id = _run_ids(run)
    if job_id:
        db.set_job_run(job_id, run_id, dataset_id)
    log("info", "scrape",
        f"Run {run_id} en curso · dataset {dataset_id} (recuperable)", job_id)
    run = client.run(run_id).wait_for_finish()
    run_id, dataset_id = _run_ids(run)
    if job_id:
        db.set_job_run(job_id, run_id, dataset_id)
    return run


# ---------- TikTok item → internal post shape ----------

def _hashtag_names(item: dict) -> list[str]:
    """TikTok hashtags arrive as objects {name, hashtagId, ...}."""
    out: list[str] = []
    for h in item.get("hashtags") or []:
        if isinstance(h, dict):
            name = h.get("name") or h.get("hashtag")
            if name:
                out.append(name)
        elif isinstance(h, str):
            out.append(h)
    return out


def _mention_names(item: dict) -> list[str]:
    """`mentions` is a string list; `detailedMentions` carries objects."""
    out: list[str] = []
    for m in item.get("mentions") or []:
        if isinstance(m, str):
            out.append(m.lstrip("@"))
        elif isinstance(m, dict) and m.get("uniqueId"):
            out.append(m["uniqueId"])
    for m in item.get("detailedMentions") or []:
        if isinstance(m, dict) and m.get("uniqueId"):
            out.append(m["uniqueId"])
    return list(dict.fromkeys(out))


def normalize_item(item: dict) -> dict:
    """Map a clockworks/tiktok-scraper dataset item onto the fields
    db.upsert_post() expects.

    Types: 'Video' (normal video) | 'Slideshow' (isSlideshow photo posts).
    """
    video_meta = item.get("videoMeta") or {}
    music_meta = item.get("musicMeta") or {}
    media_urls = item.get("mediaUrls") or []
    covers = item.get("covers") or []

    # Video file: the actor's KV-store link (stable, needs the paid add-on)
    # wins over the expiring TikTok CDN downloadAddr.
    video_url = None
    for u in media_urls:
        if isinstance(u, str) and (".mp4" in u or "api.apify.com" in u):
            video_url = u
            break
    if not video_url:
        video_url = (media_urls[0] if media_urls else None) \
            or video_meta.get("downloadAddr")

    is_slideshow = bool(item.get("isSlideshow"))
    return {
        "id": str(item.get("id") or ""),
        "shortCode": str(item.get("id") or ""),
        "type": "Slideshow" if is_slideshow else "Video",
        "productType": "slideshow" if is_slideshow else "video",
        "caption": item.get("text"),
        "hashtags": _hashtag_names(item),
        "mentions": _mention_names(item),
        "url": item.get("webVideoUrl") or item.get("url"),
        "timestamp": item.get("createTimeISO"),
        "likesCount": item.get("diggCount"),
        "commentsCount": item.get("commentCount"),
        "videoPlayCount": item.get("playCount"),
        "shareCount": item.get("shareCount"),
        "collectCount": item.get("collectCount"),
        "repostCount": item.get("repostCount"),
        "videoDuration": video_meta.get("duration"),
        "isPinned": item.get("isPinned"),
        "isSponsored": bool(item.get("isAd") or item.get("isSponsored")),
        "displayUrl": (covers[0] if covers else None)
            or video_meta.get("coverUrl"),
        "videoUrl": None if is_slideshow else video_url,
        "audioUrl": music_meta.get("playUrl"),
        "alt": video_meta.get("aiVideoDescription") or item.get("alt"),
        "music": {
            "song_name": music_meta.get("musicName"),
            "artist_name": music_meta.get("musicAuthor"),
            "original": music_meta.get("musicOriginal"),
        } if music_meta else None,
        "locationName": item.get("locationCreated")
            or (item.get("locationMeta") or {}).get("locationName"),
        "slideshowImageLinks": item.get("slideshowImageLinks") or [],
    }


def _author_username(item: dict, fallback: str) -> str:
    author = item.get("authorMeta") or {}
    return author.get("name") or item.get("ownerUsername") or fallback


def _profile_from_author(author: dict, username: str,
                         language: str, scraped_at: str) -> None:
    """Upsert the profile row from authorMeta (rich on profile-section runs)."""
    db.upsert_profile({
        "username": username,
        "fullName": author.get("nickName"),
        "biography": author.get("signature"),
        "followersCount": author.get("fans"),
        "followsCount": author.get("following"),
        "postsCount": author.get("video"),
        "profilePicUrl": author.get("avatar"),
        "url": author.get("profileUrl")
            or f"https://www.tiktok.com/@{username}",
    }, language, scraped_at)


def _persist_profile_items(items: list[dict], profile_url: str, username: str,
                           language: str, job_id: str | None = None) -> list[str]:
    """Upsert the profile row + every dataset item. Returns post ids."""
    now = datetime.now(timezone.utc).isoformat()
    skipped = 0
    # authorMeta carries profile metadata on profile-section runs.
    first_author = (items[0].get("authorMeta") or {}) if items else {}
    _profile_from_author(first_author, username, language, now)
    ids: list[str] = []
    for item in items:
        if item.get("errorCode") or not item.get("id"):
            skipped += 1
            continue
        owner = _author_username(item, username)
        db.upsert_post(normalize_item(item), owner, now, raw=item)
        ids.append(str(item["id"]))
    if skipped:
        log("warn", "scrape", f"{skipped} items omitidos (error o sin id)", job_id)
    log("ok", "scrape", f"{len(ids)} videos guardados para @{username}", job_id)
    return ids


def _persist_url_items(items: list[dict], username: str, source: str,
                       job_id: str | None = None) -> list[str]:
    """Upsert dataset items scraped by direct post URL. Returns post ids."""
    now = datetime.now(timezone.utc).isoformat()
    ids: list[str] = []
    skipped = 0
    for item in items:
        if item.get("errorCode") or not item.get("id"):
            skipped += 1
            continue
        owner = _author_username(item, username)
        if source == "manual":
            db.ensure_stub_profile(owner, now)
        db.upsert_post(normalize_item(item), owner, now,
                       source=source, raw=item)
        ids.append(str(item["id"]))
    if skipped:
        log("warn", "scrape", f"{skipped} items omitidos (error o sin id)", job_id)
    return ids


def _media_flags(download_media: bool) -> dict:
    """Charged add-ons that make the actor store binaries in its KV store —
    the only way to get non-expiring media URLs for our local downloader."""
    if not download_media:
        return {}
    return {
        "shouldDownloadVideos": True,
        "shouldDownloadCovers": True,
        "shouldDownloadSlideshowImages": True,
        "shouldDownloadAvatars": True,
    }


def scrape_profile_posts(
    profile_url: str,
    language: str,
    results_limit: int = 30,
    only_newer_than: str | None = None,
    download_media: bool = True,
    job_id: str | None = None,
) -> int:
    """Blocking worker: run the actor, persist profile + posts to SQLite."""
    if not APIFY_API_TOKEN:
        raise ApifyError("APIFY_API_TOKEN is not set in backend/.env")

    username = username_from_url(profile_url)
    client = ApifyClient(APIFY_API_TOKEN)
    run_input: dict = {
        "profiles": [username],
        "profileScrapeSections": ["videos"],
        "profileSorting": "latest",
        "resultsPerPage": results_limit,
        **_media_flags(download_media),
    }
    if only_newer_than:
        run_input["oldestPostDateUnified"] = only_newer_than

    log("step", "scrape", f"Lanzando actor {ACTOR_ID} · @{username} · limit={results_limit}", job_id)
    run = _call_actor(client, run_input, job_id=job_id)
    status = (run.get("status") if isinstance(run, dict)
              else getattr(run, "status", "UNKNOWN"))
    log("info", "scrape", f"Run terminado · status={status}", job_id)

    items = _dataset_items(client, run, job_id)
    log("info", "scrape", f"{len(items)} items recibidos del dataset", job_id)

    _record_run_cost(run, "scrape-profile", profile_username=username,
                     job_id=job_id, items=len(items))
    return len(_persist_profile_items(items, profile_url, username, language, job_id))


def scrape_posts_by_urls(
    post_urls: list[str],
    username: str,
    job_id: str | None = None,
    source: str = "profile",
    download_media: bool = False,
) -> int:
    """Refresh metrics for a targeted list of video URLs.

    Cheap alternative to feed scrolling: each URL costs exactly one result.
    Media add-ons stay off by default — this is a metrics refresh, not a
    media harvest (CDN links expire anyway).
    """
    if not APIFY_API_TOKEN:
        raise ApifyError("APIFY_API_TOKEN is not set in backend/.env")
    if not post_urls:
        return 0

    client = ApifyClient(APIFY_API_TOKEN)
    run_input = {
        "postURLs": post_urls,
        "scrapeAdditionalAuthorMeta": True,
        **_media_flags(download_media),
    }
    log("step", "scrape", f"Lanzando actor (refresh {len(post_urls)} posts por URL)", job_id)
    run = _call_actor(client, run_input, job_id=job_id)
    items = _dataset_items(client, run, job_id)
    _record_run_cost(
        run, "saved-posts-refresh" if source == "manual" else "refresh-posts",
        profile_username=None if source == "manual" else username,
        job_id=job_id, items=len(items))
    ids = _persist_url_items(items, username, source, job_id)
    log("ok", "scrape", f"{len(ids)}/{len(post_urls)} posts refrescados", job_id)
    return len(ids)


def scrape_post_comments(post_url: str, results_limit: int = 100,
                         job_id: str | None = None,
                         post_id: str | None = None) -> list[dict]:
    """Run the comments actor for a single video URL."""
    if not APIFY_API_TOKEN:
        raise ApifyError("APIFY_API_TOKEN is not set in backend/.env")
    client = ApifyClient(APIFY_API_TOKEN)
    run_input = {
        "postURLs": [post_url],
        "commentsPerPost": results_limit,
    }
    log("step", "comments", f"Lanzando actor (comments) · {post_url}", job_id)
    run = _call_actor(client, run_input, actor_id=COMMENTS_ACTOR_ID, job_id=job_id)
    items = _dataset_items(client, run, job_id)
    _record_run_cost(run, "comments", actor_id=COMMENTS_ACTOR_ID,
                     post_id=post_id, job_id=job_id, items=len(items))
    log("ok", "comments", f"{len(items)} comentarios recibidos", job_id)
    return items


# ---------- Orphaned-run recovery ----------
# If the server dies mid-scrape, the paid-for Apify dataset is still there.
# These helpers re-harvest it by dataset id — no new actor run, no new cost.


def _recover_items(client: ApifyClient, dataset_id: str,
                   job_id: str | None = None) -> list[dict]:
    log("step", "scrape", f"Recuperando dataset huérfano {dataset_id}…", job_id)
    return _dataset_items(client, {"defaultDatasetId": dataset_id}, job_id)


def _record_recovered_cost(client: ApifyClient, run_id: str | None,
                           operation: str, username: str | None,
                           job_id: str | None, items: int) -> None:
    if not run_id:
        return
    try:
        run = client.run(run_id).get()
    except Exception:  # noqa: BLE001 — cost logging must never break recovery
        return
    if run:
        _record_run_cost(run, operation, profile_username=username,
                         job_id=job_id, items=items)


def recover_profile_posts(dataset_id: str, username: str, language: str = "auto",
                          run_id: str | None = None,
                          job_id: str | None = None) -> list[str]:
    """Harvest the dataset of a finished-but-interrupted profile scrape."""
    client = ApifyClient(APIFY_API_TOKEN)
    items = _recover_items(client, dataset_id, job_id)
    _record_recovered_cost(client, run_id, "scrape-profile",
                           username, job_id, len(items))
    url = f"https://www.tiktok.com/@{username}"
    return _persist_profile_items(items, url, username, language, job_id)


def recover_url_posts(dataset_id: str, username: str | None = None,
                      source: str = "manual", run_id: str | None = None,
                      job_id: str | None = None) -> list[str]:
    """Harvest the dataset of a finished-but-interrupted post-URL scrape."""
    client = ApifyClient(APIFY_API_TOKEN)
    items = _recover_items(client, dataset_id, job_id)
    _record_recovered_cost(
        client, run_id,
        "saved-posts-refresh" if source == "manual" else "refresh-posts",
        None if source == "manual" else username, job_id, len(items))
    return _persist_url_items(items, username or "manual", source, job_id)
