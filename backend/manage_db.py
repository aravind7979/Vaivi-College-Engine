"""
Vaivi College Engine - Cloud & Local Database Management Utility
Run on your local machine or via SSH on your AWS EC2 instance:
    python manage_db.py
"""

import os
import shutil
from pathlib import Path
from app.database import Sessionlocal, engine, Base
from app.models import College, User, Document, SessionRecord, EmailVerification

RAW_DATA_DIR = Path(__file__).resolve().parent / "app" / "data" / "raw"

def view_summary(db):
    print("\n" + "=" * 55)
    print("       📊 VAIVI COLLEGE ENGINE - DATABASE SUMMARY")
    print("=" * 55)
    
    colleges = db.query(College).all()
    print(f"\n🏛️ Registered Colleges ({len(colleges)}):")
    if not colleges:
        print("   (No colleges registered yet)")
    for c in colleges:
        user_count = db.query(User).filter(User.college_code == c.college_code).count()
        doc_count = db.query(Document).filter(Document.college_code == c.college_code).count()
        print(f"   • [{c.college_code}] {c.name}")
        print(f"     - Users: {user_count} | Documents: {doc_count}")

    users = db.query(User).all()
    print(f"\n👥 Total Users ({len(users)}):")
    students = [u for u in users if u.role == "student"]
    faculty = [u for u in users if u.role == "faculty"]
    approved_faculty = len([f for f in faculty if f.status == "approved"])
    pending_faculty = len([f for f in faculty if f.status == "pending"])
    print(f"   • Students: {len(students)}")
    print(
    f"   • Faculty: {len(faculty)} "
    f"({approved_faculty} approved, {pending_faculty} pending)"
    )

    docs = db.query(Document).all()
    print(f"\n📄 Total Published Documents: {len(docs)}")
    print("=" * 55 + "\n")

def reset_database(db):
    print("\n" + "!" * 55)
    print("   ⚠️ WARNING: YOU ARE ABOUT TO WIPE ALL DATABASE DATA!")
    print("   This deletes all colleges, users, notices, and uploaded files.")
    print("!" * 55)
    
    confirm = input("Type 'RESET' in capital letters to confirm: ").strip()
    if confirm != "RESET":
        print("❌ Reset cancelled. No changes were made.")
        return

    print("\n🧹 Cleaning database tables...")
    db.query(EmailVerification).delete()
    db.query(SessionRecord).delete()
    db.query(Document).delete()
    db.query(User).delete()
    db.query(College).delete()
    db.commit()

    print("📁 Cleaning uploaded raw document files...")
    if RAW_DATA_DIR.exists():
        for item in RAW_DATA_DIR.iterdir():
            if item.is_dir():
                shutil.rmtree(item, ignore_errors=True)
            elif item.is_file() and not item.name.startswith("."):
                try:
                    item.unlink()
                except Exception:
                    pass

    print("✅ All database records and uploaded files have been wiped completely!")
    print("\n💡 You can now onboard a fresh college by running:")
    print("   python onboard_college.py\n")

def delete_recent_document(db):
    print("\n" + "=" * 55)
    print("       🗑️ DELETE RECENT / SPECIFIC DOCUMENT")
    print("=" * 55)

    recent_docs = db.query(Document).order_by(Document.id.desc()).limit(10).all()
    if not recent_docs:
        print("❌ No documents found in database.")
        return

    print("\nRecent Documents (Latest 10):")
    for idx, d in enumerate(recent_docs, 1):
        created_str = d.created_at.strftime("%Y-%m-%d %H:%M") if d.created_at else "N/A"
        print(f"  [{d.id}] \"{d.title}\" | College: {d.college_code} | Type: {d.content_type} | {created_str}")

    most_recent = recent_docs[0]
    print(f"\n👉 Most recent document is: [{most_recent.id}] \"{most_recent.title}\"")
    
    choice = input(f"\nPress ENTER or type 'y' to delete most recent document [{most_recent.id}],\nOR type specific Document ID to delete (or 'c' to cancel): ").strip()

    if choice.lower() == 'c':
        print("❌ Operation cancelled.")
        return

    target_doc = None
    if choice == "" or choice.lower() == "y":
        target_doc = most_recent
    else:
        try:
            target_id = int(choice)
            target_doc = db.query(Document).filter(Document.id == target_id).first()
            if not target_doc:
                print(f"❌ Document with ID {target_id} not found.")
                return
        except ValueError:
            print("❌ Invalid input. Cancelled.")
            return

    # Delete physical file if exists
    if target_doc.file_path:
        file_path = RAW_DATA_DIR / target_doc.college_code / Path(target_doc.file_path).name
        if file_path.exists():
            try:
                file_path.unlink()
                print(f"🗑️ Deleted physical file from disk: {file_path.name}")
            except Exception as e:
                print(f"⚠️ Could not delete file {file_path}: {e}")

    # Delete from DB
    doc_id = target_doc.id
    doc_title = target_doc.title
    db.delete(target_doc)
    db.commit()
    print(f"✅ Successfully deleted document [{doc_id}] \"{doc_title}\" from database!")
    print("\n💡 NOTE: If running on AWS EC2, run 'sudo systemctl restart campusiq' to reload the in-memory search index.\n")

def main():
    Base.metadata.create_all(bind=engine)
    db = Sessionlocal()
    try:
        while True:
            print("\n" + "=" * 45)
            print("   VAIVI COLLEGE ENGINE - DATABASE MANAGER")
            print("=" * 45)
            print("1. 📊 View Database Summary (Colleges, Users, Docs)")
            print("2. 🗑️ Delete Recent / Specific Document")
            print("3. 🧹 Clean Reset (Wipe all data & start fresh)")
            print("4. 🚪 Exit")
            
            try:
                choice = input("\nEnter choice (1-4): ").strip()
            except EOFError:
                print("\nInput closed. Exiting database manager.")
                break
            if choice == "1":
                view_summary(db)
            elif choice == "2":
                delete_recent_document(db)
            elif choice == "3":
                reset_database(db)
            elif choice == "4":
                print("Goodbye!")
                break
            else:
                print("Invalid choice, please select 1 to 4.")
    finally:
        db.close()

if __name__ == "__main__":
    main()
