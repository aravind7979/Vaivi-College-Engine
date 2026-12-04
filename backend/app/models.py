from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, UniqueConstraint, Text
from .database import Base 
from datetime import datetime 

class College(Base):
    __tablename__ = "colleges"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    college_code = Column(String(20), unique=True, nullable=False, index=True)
    admin_password_hash = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

class User(Base): 
    __tablename__ = "users" 

    id = Column(Integer, primary_key=True, index=True) 
    name = Column(String(100), nullable=False) 
    college_code = Column(
        String(20), 
        ForeignKey("colleges.college_code"),
        nullable=False, 
        index=True
    )
    email = Column(String(255), nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False)
    faculty_code = Column(String(50), nullable=True)
    branch = Column(String(50), default="ALL", nullable=True)
    year = Column(String(20), default="ALL", nullable=True)
    section = Column(String(20), default="ALL", nullable=True)
    status = Column(String(20), default="approved")
    created_at = Column(DateTime, default=datetime.utcnow) 
    __table_args__ = (
        UniqueConstraint('college_code', 'email', name='unique_user_college_email'),
    )


class SessionRecord(Base):
    __tablename__ = "session"

    id = Column(String(64),primary_key= True, index = True)
    user_id = Column(Integer, nullable=True)
    college_code = Column(String(20), nullable=True)
    role = Column(String(20), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    expires_at = Column(DateTime, nullable=False)

class Document(Base):
    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    college_code = Column(String(20), ForeignKey("colleges.college_code"), nullable=False, index=True)
    content_type = Column(String(50), default = "pdf")
    extracted_content = Column(Text, nullable = False)
    file_path = Column(String(500), nullable=True)
    url = Column(String(1000), nullable = True)
    uploaded_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    target_branch = Column(String(100), default="ALL", nullable=False)
    target_year = Column(String(50), default="ALL", nullable=False)
    target_section = Column(String(50), default="ALL", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    
class EmailVerification(Base):
    __tablename__ = "email_verifications"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), nullable=False, index=True)
    college_code = Column(String(20), nullable=False)
    otp_code = Column(String(6), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

class PushSubscription(Base):
    __tablename__ = "push_subscriptions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    college_code = Column(String(20), ForeignKey("colleges.college_code"), nullable=False, index=True)
    endpoint = Column(Text, unique=True, nullable=False)
    p256dh = Column(String(255), nullable=False)
    auth = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)