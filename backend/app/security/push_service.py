import os
import json

from pywebpush import webpush, WebPushException
from sqlalchemy.orm import Session
from ..models import PushSubscription

VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY")
VAPID_CLAIMS_EMAIL = os.getenv("VAPID_CLAIMS_EMAIL", "mailto:vaivitechnologies@gmail.com")

def send_push_to_user(db: Session, sub: PushSubscription, payload: dict):
    subscription_info = {
        "endpoint": sub.endpoint,
        "keys": {
            "p256dh": sub.p256dh,
            "auth": sub.auth
        }
    }

    vapid_claims = {
        "sub": VAPID_CLAIMS_EMAIL
    }

    try:
        webpush(
            subscription_info=subscription_info,
            data=json.dumps(payload),
            vapid_private_key=VAPID_PRIVATE_KEY,
            vapid_claims=vapid_claims
        )
    except WebPushException as ex:
        if ex.response and ex.response.status_code in [404, 410]:
            print(f"Dead subscription found. Removing: {sub.id}")
            db.delete(sub)
            db.commit()
        else:
            print(f"Failed to send push to sub {sub.id}: {ex}")