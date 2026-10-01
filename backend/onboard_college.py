import sys
from app.database import Sessionlocal
from app.models import College
from app.security.password import hash_password

def onboard():
    print("=== Vaivi College Engine Tenant Onboarding ===")
    name = input("Enter College Full Name (e.g. Kommuri Pratap Reddy Institute of Technology): ").strip()
    code = input("Enter College Code (e.g. KPRIT): ").strip().upper()
    password = input("Enter College Password: ").strip()

    if not name or not code or not password:
        print("Error: All Feilds are required.")
        return

    db = Sessionlocal()
    try:
        existing = db.query(College).filter(College.college_code == code).first()
        if existing:
            print(f"Error: College with code '{code}' already exists!")
            return

        college = College(
            name=name,
            college_code=code,
            admin_password_hash=hash_password(password)
        )
        db.add(college)
        db.commit()
        print(f"\n[SUCCESS] Successfully onboarded {name} ({code})!")
        print(f"Share these credentials with the College Admin:")
        print(f"  College Code: {code}")
        print(f"  Password:     {password}\n")

    finally:
        db.close()

if __name__ == "__main__":
    onboard()