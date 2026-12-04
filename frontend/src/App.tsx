import { useState, useEffect, useRef } from 'react'
import './App.css'

// Dynamically match custom API base from env (or relative /api on Vercel), or localhost for development
const getInitialApiBase = () => {
  // If running on an HTTPS origin (like Vercel), ALWAYS use the relative /api proxy
  // unless an explicit https:// API domain is provided. This completely eliminates Mixed Content blocks!
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    const envBase = (import.meta as any).env?.VITE_API_BASE_URL
    if (envBase && String(envBase).trim().startsWith('https://')) {
      return String(envBase).trim().replace(/\/+$/, '')
    }
    return '/api'
  }

  // Local development fallback
  const envBase = (import.meta as any).env?.VITE_API_BASE_URL
  if (envBase) return String(envBase).trim().replace(/\/+$/, '')

  return typeof window !== 'undefined' && window.location.hostname ? `http://${window.location.hostname}:8000` : 'http://localhost:8000'
}

const API_BASE = getInitialApiBase()

// ==================== TYPES & INTERFACES ====================
export interface User {
  id: number
  name: string
  email: string
  role: string // 'student' | 'faculty' | 'admin'
  college_code: string
  faculty_code?: string
  branch?: string
  year?: string
  section?: string
  status?: string // 'approved' | 'pending' | 'rejected'
}

export interface PendingFaculty {
  id: number
  name: string
  email: string
  college_code: string
  faculty_code: string
  created_at: string
}

export interface SubLink {
  title: string
  desc: string
}

export interface DocumentItem {
  id: number | string
  title: string
  breadcrumb?: string
  url?: string
  snippet?: string
  category?: string
  department?: string
  file_type?: string
  file_size?: string
  college_code?: string
  file_path?: string
  content_type?: string // 'pdf' | 'image' | 'text'
  score?: number
  updated_date?: string
  target_branch?: string
  target_year?: string
  target_section?: string
  sub_links?: SubLink[]
  content?: string
}

export interface SearchResponse {
  query: string
  suggestion?: string | null
  total_results: number
  execution_time_ms: number
  documents: DocumentItem[]
}

// Built-in default campus knowledge base for offline fallback notice only
const DEFAULT_CAMPUS_DOCS: DocumentItem[] = [
  {
    id: 1,
    title: 'Offline Notice: Vaivi College Engine Backend Not Connected',
    breadcrumb: 'Vaivi College Engine System › offline',
    url: 'https://vaivicollege.internal/docs',
    category: 'Circulars',
    department: 'Campus Repository',
    file_type: 'SYS',
    file_size: '1 KB',
    updated_date: 'Today',
    snippet: 'Vaivi College Engine is currently in offline mode. Ensure your FastAPI backend is running on port 8000 and you are signed in to search live uploaded documents.',
    content: 'Connect to your backend server (FastAPI on port 8000) to search through college documents and circulars.'
  }
]

const DEFAULT_SUGGESTIONS: string[] = []

const roundFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

type ViewState = 'home' | 'results' | 'login' | 'signup' | 'admin'

const CANONICAL_TABS = [
  'ALL',
  'OFFICIAL CIRCULARS',
  'ACADEMICS',
  'TIMETABLES',
  'TRAINING & PLACEMENTS',
  'EVENTS & OPPORTUNITIES'
] as const

const BRANCH_OPTIONS = ['CSE', 'CSM', 'AIML', 'CSD', 'ECE', 'EEE', 'MECH', 'CIVIL', 'IT'] as const

const YEAR_OPTIONS = [
  { value: '1', label: '1st Year' },
  { value: '2', label: '2nd Year' },
  { value: '3', label: '3rd Year' },
  { value: '4', label: '4th Year' }
] as const

const SECTION_OPTIONS = ['ALL', 'A', 'B', 'C', 'D'] as const

const isTargetedDoc = (doc: DocumentItem): boolean =>
  Boolean(
    (doc.target_branch && doc.target_branch !== 'ALL') ||
    (doc.target_year && doc.target_year !== 'ALL') ||
    (doc.target_section && doc.target_section !== 'ALL')
  )

const formatAudienceLabel = (doc: DocumentItem): string => {
  const parts: string[] = []
  if (doc.target_year && doc.target_year !== 'ALL') parts.push(`Year ${doc.target_year}`)
  if (doc.target_branch && doc.target_branch !== 'ALL') parts.push(doc.target_branch)
  if (doc.target_section && doc.target_section !== 'ALL') parts.push(`Sec ${doc.target_section}`)
  return parts.length > 0 ? `🎯 ${parts.join(' • ')}` : '🌐 Campus-Wide'
}

interface CustomShortcut {
  name: string
  url: string
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

const renderBrandLogo = (className: string, onClick: () => void) => (
  <div className={className} style={{ cursor: 'pointer' }} onClick={onClick}>
    <span className="brand-vaivi">Vaivi</span>
    <span className="brand-engine">College Engine</span>
  </div>
)

function App() {
  // ==================== NAVIGATION & AUTH STATE ====================
  const [view, setView] = useState<ViewState>('home')
  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [pushSubscribed, setPushSubscribed] = useState<boolean>(false)
  const [pushLoading, setPushLoading] = useState<boolean>(false)

  // Login Form States (Supports both User & Admin login)
  const [loginTab, setLoginTab] = useState<'user' | 'admin'>('user')
  const [loginCollegeCode, setLoginCollegeCode] = useState<string>('')
  const [loginEmail, setLoginEmail] = useState<string>('')
  const [loginPassword, setLoginPassword] = useState<string>('')
  const [adminPassword, setAdminPassword] = useState<string>('')
  const [showLoginPassword, setShowLoginPassword] = useState<boolean>(false)
  const [showAdminPassword, setShowAdminPassword] = useState<boolean>(false)
  const [loginError, setLoginError] = useState<string | null>(null)
  const [loginSuccessMsg, setLoginSuccessMsg] = useState<string | null>(null)
  const [loginSubmitting, setLoginSubmitting] = useState<boolean>(false)

  // Signup Form States (Multi-Tenant + Role Governance)
  const [signupName, setSignupName] = useState<string>('')
  const [signupCollegeCode, setSignupCollegeCode] = useState<string>('')
  const [signupEmail, setSignupEmail] = useState<string>('')
  const [signupPassword, setSignupPassword] = useState<string>('')
  const [signupRole, setSignupRole] = useState<'student' | 'faculty'>('student')
  const [signupFacultyCode, setSignupFacultyCode] = useState<string>('')
  const [signupBranch, setSignupBranch] = useState<string>('CSE')
  const [signupYear, setSignupYear] = useState<string>('1')
  const [signupSection, setSignupSection] = useState<string>('ALL')
  const [signupError, setSignupError] = useState<string | null>(null)
  const [signupSuccessMsg, setSignupSuccessMsg] = useState<string | null>(null)
  const [signupSubmitting, setSignupSubmitting] = useState<boolean>(false)

  // Email Verification OTP State
  const [signupOtpDigits, setSignupOtpDigits] = useState<string[]>(['', '', '', '', '', ''])
  const [otpSent, setOtpSent] = useState<boolean>(false)
  const [otpSending, setOtpSending] = useState<boolean>(false)
  const [otpVerified, setOtpVerified] = useState<boolean>(false)
  const [otpStatusMsg, setOtpStatusMsg] = useState<string | null>(null)
  const [otpErrorMsg, setOtpErrorMsg] = useState<string | null>(null)
  const [showSignupPassword, setShowSignupPassword] = useState<boolean>(false)
  const [resendCooldown, setResendCooldown] = useState<number>(0)
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([])

  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000)
      return () => clearTimeout(timer)
    }
  }, [resendCooldown])

  // College Admin Dashboard State
  const [pendingFaculty, setPendingFaculty] = useState<PendingFaculty[]>([])
  const [pendingLoading, setPendingLoading] = useState<boolean>(false)
  const [pendingError, setPendingError] = useState<string | null>(null)
  const [adminActionMsg, setAdminActionMsg] = useState<string | null>(null)

  // Publish Circular Modal State (Faculty Only)
  const [showPublishModal, setShowPublishModal] = useState<boolean>(false)
  const [publishType, setPublishType] = useState<'file' | 'text'>('file')
  const [publishTitle, setPublishTitle] = useState<string>('')
  const [publishCategory, setPublishCategory] = useState<string>('OFFICIAL CIRCULARS')
  const [publishDesc, setPublishDesc] = useState<string>('')
  const [publishFile, setPublishFile] = useState<File | null>(null)
  const [publishRawText, setPublishRawText] = useState<string>('')
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  const [publishStatus, setPublishStatus] = useState<string | null>(null)
  const [publishUploading, setPublishUploading] = useState<boolean>(false)
  const [publishAudienceMode, setPublishAudienceMode] = useState<'auto' | 'all' | 'custom'>('auto')
  const [publishTargetBranch, setPublishTargetBranch] = useState<string>('ALL')
  const [publishTargetYear, setPublishTargetYear] = useState<string>('ALL')
  const [publishTargetSection, setPublishTargetSection] = useState<string>('ALL')

  // ==================== SEARCH & RESULTS STATE ====================
  const [query, setQuery] = useState<string>('')
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false)
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false)
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState<number>(-1)
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL')
  const [feedScope, setFeedScope] = useState<'my_stream' | 'campus_hub'>('my_stream')
  const [isLatestMode, setIsLatestMode] = useState<boolean>(false)
  const [results, setResults] = useState<DocumentItem[]>([])
  const [searchSuggestion, setSearchSuggestion] = useState<string | null>(null)
  const [loading, setLoading] = useState<boolean>(false)
  const [searchTime, setSearchTime] = useState<number>(0.03)
  const [selectedDoc, setSelectedDoc] = useState<DocumentItem | null>(null)
  const [backendSource, setBackendSource] = useState<'fastapi' | 'preview'>('preview')
  const [recentSearches, setRecentSearches] = useState<string[]>([])

  // Custom Shortcuts State (Chrome-like New Tab Shortcuts)
  const [customShortcuts, setCustomShortcuts] = useState<CustomShortcut[]>([])
  const [showAddShortcutModal, setShowAddShortcutModal] = useState<boolean>(false)
  const [newShortcutName, setNewShortcutName] = useState<string>('')
  const [newShortcutUrl, setNewShortcutUrl] = useState<string>('')

  const searchBoxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // ==================== AUTH CHECK ON LOAD (GET /me) ====================
  useEffect(() => {
    fetch(`${API_BASE}/me`, {
      method: 'GET',
      credentials: 'include'
    })
      .then((res) => {
        if (res.ok) return res.json()
        throw new Error('No active session')
      })
      .then((data: User) => {
        setCurrentUser(data)
        if (data.role === 'admin') {
          fetchPendingFaculty(data.college_code)
        }
      })
      .catch(() => {
        setCurrentUser(null)
      })
  }, [])

  // Load recent searches and custom shortcuts from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem('vaivi_recent_searches') || localStorage.getItem('campusiq_recent_searches')
      if (stored) {
        setRecentSearches(JSON.parse(stored))
      }
    } catch (e) {
      console.error(e)
    }

    try {
      const storedShortcuts = localStorage.getItem('vaivi_custom_shortcuts')
      if (storedShortcuts) {
        setCustomShortcuts(JSON.parse(storedShortcuts))
      }
    } catch (e) {
      console.error(e)
    }
  }, [])

  // Check if push notifications are already enabled on this device
  useEffect(() => {
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      navigator.serviceWorker.ready.then((reg) => {
        reg.pushManager.getSubscription().then((sub) => {
          if (sub) setPushSubscribed(true)
        })
      }).catch(() => {})
    }
  }, [currentUser])

  const togglePushNotification = async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      alert('Push notifications are not supported on this browser.')
      return
    }

    if (!currentUser) {
      alert('Please sign in to your college account to receive push notifications.')
      setView('login')
      return
    }

    try {
      setPushLoading(true)
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        alert('Notification permission was denied. Please allow notifications in your browser site settings.')
        return
      }

      const keyRes = await fetch(`${API_BASE}/notifications/vapid-public-key`)
      if (!keyRes.ok) throw new Error('Could not fetch server notification keys.')
      const { public_key } = await keyRes.json()

      const reg = await navigator.serviceWorker.ready
      let sub = await reg.pushManager.getSubscription()
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(public_key)
        })
      }

      const subJson = sub.toJSON()
      const payload = {
        endpoint: sub.endpoint,
        keys: {
          p256dh: subJson.keys?.p256dh || '',
          auth: subJson.keys?.auth || ''
        }
      }

      const saveRes = await fetch(`${API_BASE}/notifications/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      })

      if (saveRes.ok) {
        setPushSubscribed(true)
        alert(`🔔 Notifications enabled! You will now receive instant alerts whenever new circulars are published for ${currentUser.college_code}.`)
      } else {
        const errData = await saveRes.json()
        throw new Error(errData.detail || 'Failed to save subscription.')
      }
    } catch (err: any) {
      console.error('[Push Subscription Error]', err)
      alert(err.message || 'Could not enable push notifications.')
    } finally {
      setPushLoading(false)
    }
  }

  // ==================== WHATSAPP SHARE & PUSH CLICK LISTENER ====================
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const docIdParam = params.get('doc_id')
    if (docIdParam) {
      window.history.replaceState({}, document.title, window.location.pathname)
      fetch(`${API_BASE}/documents/latest?limit=20`, { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.documents) {
            const found = data.documents.find((d: any) => String(d.id) === docIdParam)
            if (found) setSelectedDoc(found)
          }
        })
        .catch((e) => console.error('[Push doc_id open error]', e))
    }

    if (params.get('shared') === '1') {
      window.history.replaceState({}, document.title, window.location.pathname)

      const retrieveSharedFile = async () => {
        try {
          if (!('caches' in window)) return
          const cache = await caches.open('vaivi-share-target')
          const cachedResponse = await cache.match('/shared-file-data')
          if (cachedResponse) {
            const blob = await cachedResponse.blob()
            const rawFileName = cachedResponse.headers.get('x-file-name')
            const fileName = rawFileName ? decodeURIComponent(rawFileName) : 'shared_circular.pdf'
            const fileType = cachedResponse.headers.get('x-file-type') || 'application/pdf'
            const shareTitle = cachedResponse.headers.get('x-share-title')
            const shareText = cachedResponse.headers.get('x-share-text')
            const rawShareTitle = shareTitle ? decodeURIComponent(shareTitle).trim() : ''
            const rawShareText = shareText ? decodeURIComponent(shareText).trim() : ''

            // Discard WhatsApp auto-generated text like "Document from <user>", "Photo from <user>", etc.
            const isGenericShareText = (str: string) =>
              /^(document|photo|image|file|forwarded)\s+from/i.test(str)

            let candidateTitle = ''
            if (rawShareTitle && !isGenericShareText(rawShareTitle)) {
              candidateTitle = rawShareTitle
            } else if (rawShareText && !isGenericShareText(rawShareText)) {
              candidateTitle = rawShareText
            }

            let fallbackFileName = fileName.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ')
            if (/^(whatsapp image|img \d|image \d)/i.test(fallbackFileName.trim())) {
              fallbackFileName = 'Campus Notice'
            }

            const cleanTitle = candidateTitle || fallbackFileName

            const file = new File([blob], fileName, { type: fileType })
            await cache.delete('/shared-file-data')

            // ================= ROLE & AUTH GUARD =================
            let activeUser = currentUser
            if (!activeUser) {
              try {
                const meRes = await fetch(API_BASE + '/me', { credentials: 'include' })
                if (meRes.ok) {
                  activeUser = await meRes.json()
                  setCurrentUser(activeUser)
                }
              } catch (e) {
                activeUser = null
              }
            }

            if (!activeUser) {
              alert('Please sign in with your Faculty account to publish circulars.')
              setView('login')
              return
            }

            if (activeUser.role !== 'faculty') {
              alert('Notice publishing is restricted to verified faculty members.\nStudents can search and view circulars.')
              return
            }

            if (activeUser.status === 'pending') {
              alert('Your faculty account is pending approval by your college administrator.\nYou can publish once approved.')
              return
            }
            // =====================================================

            setPublishType('file')
            setPublishFile(file)
            setPublishTitle(cleanTitle)
            if (rawShareText && !isGenericShareText(rawShareText) && rawShareText !== cleanTitle) {
              setPublishDesc(rawShareText)
            }

            if (fileType.startsWith('image/')) {
              setImagePreviewUrl(URL.createObjectURL(file))
            } else {
              setImagePreviewUrl(null)
            }

            // Automatically open Publish Notice modal with document attached
            setShowPublishModal(true)
          }
        } catch (err) {
          console.error('[Share Target] Error reading shared file:', err)
        }
      }

      retrieveSharedFile()
    }
  }, [])

  // ==================== NATIVE MOBILE BACK BUTTON & GESTURE HANDLING ====================
  const viewRef = useRef(view)
  const selectedDocRef = useRef(selectedDoc)
  const showPublishModalRef = useRef(showPublishModal)
  const showAddShortcutModalRef = useRef(showAddShortcutModal)

  useEffect(() => { viewRef.current = view }, [view])
  useEffect(() => { selectedDocRef.current = selectedDoc }, [selectedDoc])
  useEffect(() => { showPublishModalRef.current = showPublishModal }, [showPublishModal])
  useEffect(() => { showAddShortcutModalRef.current = showAddShortcutModal }, [showAddShortcutModal])

  // Push history state when a modal opens so back swipe closes the modal instead of closing the app
  useEffect(() => {
    if (selectedDoc) {
      window.history.pushState({ type: 'modal-doc' }, '')
    }
  }, [selectedDoc])

  useEffect(() => {
    if (showPublishModal) {
      window.history.pushState({ type: 'modal-publish' }, '')
    }
  }, [showPublishModal])

  useEffect(() => {
    if (showAddShortcutModal) {
      window.history.pushState({ type: 'modal-shortcut' }, '')
    }
  }, [showAddShortcutModal])

  // Push history state when navigating away from home
  const prevViewRef = useRef(view)
  useEffect(() => {
    if (view !== 'home' && prevViewRef.current === 'home') {
      window.history.pushState({ type: 'view', view }, '')
    }
    prevViewRef.current = view
  }, [view])

  // Helper close handlers that keep browser history in sync
  const closeSelectedDoc = () => {
    if (window.history.state?.type === 'modal-doc') {
      window.history.back()
    } else {
      setSelectedDoc(null)
    }
  }

  const closePublishModal = () => {
    if (window.history.state?.type === 'modal-publish') {
      window.history.back()
    } else {
      setShowPublishModal(false)
    }
  }

  const closeAddShortcutModal = () => {
    if (window.history.state?.type === 'modal-shortcut') {
      window.history.back()
    } else {
      setShowAddShortcutModal(false)
    }
  }

  // Intercept back button / swipe gestures
  useEffect(() => {
    const handlePopState = () => {
      // 1. If document preview modal is open, close modal only
      if (selectedDocRef.current) {
        setSelectedDoc(null)
        return
      }

      // 2. If publish notice modal is open, close modal only
      if (showPublishModalRef.current) {
        setShowPublishModal(false)
        return
      }

      // 3. If add shortcut dialog is open, close dialog only
      if (showAddShortcutModalRef.current) {
        setShowAddShortcutModal(false)
        return
      }

      // 4. If in search or auth view, return to home view
      if (viewRef.current !== 'home') {
        setView('home')
        return
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setShowSuggestions(false)
        setIsInputFocused(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Fetch pending faculty for college admin
  const fetchPendingFaculty = async (_collegeCode?: string) => {
    setPendingLoading(true)
    setPendingError(null)
    try {
      const res = await fetch(`${API_BASE}/admin/faculty/pending`, {
        credentials: 'include'
      })
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data)) {
          setPendingFaculty(data)
        }
      } else {
        const err = await res.json().catch(() => ({}))
        setPendingError(err.detail || `Server returned error ${res.status}`)
      }
    } catch (err: unknown) {
      setPendingError(err instanceof Error ? err.message : 'Network error connecting to server')
    } finally {
      setPendingLoading(false)
    }
  }

  // Always refresh pending faculty when admin enters the dashboard
  useEffect(() => {
    if (view === 'admin') {
      fetchPendingFaculty()
    }
  }, [view])

  // Helper for resilient JSON response parsing (gracefully handling HTML 502/503 from Nginx/Vercel)
  const parseSafeJson = async (res: Response, fallbackError = 'Request failed') => {
    let data: any = null
    try {
      data = await res.json()
    } catch {
      if (!res.ok) {
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          throw new Error('Backend server is temporarily unreachable or restarting (502 Bad Gateway). Please check EC2 service or try again in a moment.')
        }
        throw new Error(`Server returned error (${res.status} ${res.statusText})`)
      }
    }
    if (!res.ok) {
      throw new Error(data?.detail || fallbackError)
    }
    return data
  }

  // 1. Student / Faculty Login
  const handleUserLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError(null)
    setLoginSubmitting(true)

    try {
      const res = await fetch(`${API_BASE}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          college_code: loginCollegeCode.trim().toUpperCase(),
          email: loginEmail.trim(),
          password: loginPassword
        })
      })

      const data = await parseSafeJson(res, 'Invalid credentials or account not yet approved.')

      setCurrentUser(data.user)
      setLoginEmail('')
      setLoginPassword('')
      setView('home')
    } catch (err: unknown) {
      setLoginError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setLoginSubmitting(false)
    }
  }

  // 2. College Admin Login
  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError(null)
    setLoginSubmitting(true)

    try {
      const res = await fetch(`${API_BASE}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          college_code: loginCollegeCode.trim().toUpperCase(),
          password: adminPassword
        })
      })

      const data = await parseSafeJson(res, 'Invalid College Code or Admin Password')

      setCurrentUser(data.user)
      setView('admin')
      fetchPendingFaculty(data.user.college_code)
    } catch (err: unknown) {
      setLoginError(err instanceof Error ? err.message : 'Admin login failed')
    } finally {
      setLoginSubmitting(false)
    }
  }

  // Send 6-Digit Email Verification Code via Gmail SMTP
  const handleSendOtp = async () => {
    if (!signupEmail.trim() || !signupCollegeCode.trim()) {
      setSignupError('Please enter your College Code and Email Address first.')
      return
    }
    setSignupError(null)
    setOtpErrorMsg(null)
    setOtpSending(true)

    try {
      const res = await fetch(`${API_BASE}/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: signupEmail.trim().toLowerCase(),
          college_code: signupCollegeCode.trim().toUpperCase()
        })
      })
      await parseSafeJson(res, 'Failed to send verification code')
      setOtpSent(true)
      setOtpStatusMsg(`An OTP verification code was sent to ${signupEmail.trim()}! Please check your inbox.`)
      setResendCooldown(30)
      setTimeout(() => {
        otpInputRefs.current[0]?.focus()
      }, 100)
    } catch (err: unknown) {
      setOtpErrorMsg(err instanceof Error ? err.message : 'Error sending verification code')
    } finally {
      setOtpSending(false)
    }
  }

  const handleOtpDigitChange = (index: number, value: string) => {
    if (otpVerified) return
    const cleaned = value.replace(/\D/g, '')
    const newDigits = [...signupOtpDigits]

    if (cleaned.length > 1) {
      const pastedChars = cleaned.slice(0, 6).split('')
      pastedChars.forEach((ch, i) => {
        if (i < 6) newDigits[i] = ch
      })
      setSignupOtpDigits(newDigits)
      const nextFocus = Math.min(pastedChars.length, 5)
      otpInputRefs.current[nextFocus]?.focus()
      if (newDigits.every(d => d.length === 1)) {
        setOtpVerified(true)
        setOtpStatusMsg('✅ Email verified successfully! Now set your password below.')
        setOtpErrorMsg(null)
      }
      return
    }

    newDigits[index] = cleaned
    setSignupOtpDigits(newDigits)

    if (cleaned && index < 5) {
      otpInputRefs.current[index + 1]?.focus()
    }

    if (newDigits.every(d => d.length === 1)) {
      setOtpVerified(true)
      setOtpStatusMsg('✅ Email verified successfully! Now set your password below.')
      setOtpErrorMsg(null)
    }
  }

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !signupOtpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus()
    }
  }

  // 3. Multi-Tenant User Sign Up (Student vs Faculty with OTP Verification)
  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault()
    setSignupError(null)

    if (!otpSent) {
      setSignupError('Please click [Verify Email] to verify your email address first.')
      return
    }

    const otpCode = signupOtpDigits.join('')
    if (otpCode.length !== 6) {
      setSignupError('Please enter the 6-digit OTP code sent to your email.')
      return
    }

    if (signupRole === 'faculty' && !signupFacultyCode.trim()) {
      setSignupError('Faculty Code / ID is required for faculty verification.')
      return
    }

    setSignupSubmitting(true)

    try {
      const res = await fetch(`${API_BASE}/auth/verify-and-register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: signupName.trim(),
          college_code: signupCollegeCode.trim().toUpperCase(),
          email: signupEmail.trim().toLowerCase(),
          password: signupPassword,
          role: signupRole,
          faculty_code: signupRole === 'faculty' ? signupFacultyCode.trim() : null,
          branch: signupRole === 'student' ? signupBranch : 'ALL',
          year: signupRole === 'student' ? signupYear : 'ALL',
          section: signupRole === 'student' ? signupSection : 'ALL',
          otp: otpCode
        })
      })

      await parseSafeJson(res, 'Registration failed')

      if (signupRole === 'faculty') {
        setSignupSuccessMsg(
          `Verification request sent to ${signupCollegeCode.toUpperCase()} Admin! Your account will activate as soon as your Faculty ID (${signupFacultyCode}) is verified.`
        )
      } else {
        setLoginEmail(signupEmail)
        setLoginCollegeCode(signupCollegeCode.toUpperCase())
        setLoginSuccessMsg('Email verified and account created successfully! You can sign in immediately.')
        setView('login')
      }

      setSignupName('')
      setSignupEmail('')
      setSignupPassword('')
      setSignupFacultyCode('')
      setSignupBranch('CSE')
      setSignupYear('1')
      setSignupSection('ALL')
      setSignupOtpDigits(['', '', '', '', '', ''])
      setOtpSent(false)
      setOtpVerified(false)
      setOtpStatusMsg(null)
    } catch (err: unknown) {
      setSignupError(err instanceof Error ? err.message : 'Registration failed')
    } finally {
      setSignupSubmitting(false)
    }
  }

  // 4. Logout Handler
  const handleLogout = async () => {
    try {
      await fetch(`${API_BASE}/logout`, {
        method: 'POST',
        credentials: 'include'
      })
    } catch (err) {
      console.error('Logout error:', err)
    }
    setCurrentUser(null)
    setView('home')
  }

  // 5. Admin Faculty Approval / Rejection
  const handleApproveFaculty = async (facultyId: number, facultyName: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/faculty/${facultyId}/approve`, {
        method: 'POST',
        credentials: 'include'
      })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.detail || 'Approval failed on backend')
      }
      setPendingFaculty(prev => prev.filter(f => f.id !== facultyId))
      setAdminActionMsg(`Approved faculty account for ${facultyName}. They can now log in and publish circulars!`)
      setTimeout(() => setAdminActionMsg(null), 4000)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Approval failed')
    }
  }

  const handleRejectFaculty = async (facultyId: number, facultyName: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/faculty/${facultyId}/reject`, {
        method: 'POST',
        credentials: 'include'
      })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.detail || 'Rejection failed on backend')
      }
      setPendingFaculty(prev => prev.filter(f => f.id !== facultyId))
      setAdminActionMsg(`Declined registration for ${facultyName}.`)
      setTimeout(() => setAdminActionMsg(null), 4000)
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Rejection failed')
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files ? e.target.files[0] : null
    setPublishFile(file)
    if (file && file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file)
      setImagePreviewUrl(url)
    } else {
      setImagePreviewUrl(null)
    }
    if (file && !publishTitle) {
      const nameWithoutExt = file.name.replace(/\.[^/.]+$/, '')
      setPublishTitle(nameWithoutExt)
    }
  }

  // 6. Faculty Publish Multimodal Notice Handler
  const handlePublishDocument = async (e: React.FormEvent) => {
    e.preventDefault()

    if (publishType === 'file' && !publishFile) {
      setPublishStatus('Please select a circular document (PDF / Image) to publish.')
      return
    }

    if (publishType === 'text' && !publishRawText.trim()) {
      setPublishStatus('Please paste or type the announcement text before publishing.')
      return
    }

    setPublishUploading(true)
    setPublishStatus(
      publishType === 'file'
        ? 'Uploading file & extracting content (OCR / PDF Parser)...'
        : 'Indexing announcement into College Search Engine...'
    )

    const formData = new FormData()
    if (publishType === 'file' && publishFile) {
      formData.append('file', publishFile)
      formData.append('title', publishTitle.trim() || publishFile.name)
    } else {
      formData.append('raw_text', publishRawText)
      formData.append('title', publishTitle.trim() || 'WhatsApp Campus Notice')
    }

    formData.append('category', publishCategory)
    formData.append('description', publishDesc)
    if (publishAudienceMode === 'auto') {
      formData.append('target_branch', 'AUTO')
      formData.append('target_year', 'AUTO')
      formData.append('target_section', 'AUTO')
    } else if (publishAudienceMode === 'all') {
      formData.append('target_branch', 'ALL')
      formData.append('target_year', 'ALL')
      formData.append('target_section', 'ALL')
    } else {
      formData.append('target_branch', publishTargetBranch)
      formData.append('target_year', publishTargetYear)
      formData.append('target_section', publishTargetSection)
    }
    if (currentUser?.college_code) {
      formData.append('college_code', currentUser.college_code)
    }

    try {
      const res = await fetch(`${API_BASE}/documents/upload`, {
        method: 'POST',
        credentials: 'include',
        body: formData
      })
      if (res.ok) {
        const data = await res.json()
        const docMeta = data?.document
        const audienceNote = docMeta ? ` • Tagged: ${formatAudienceLabel(docMeta)}` : ''
        setPublishStatus(`${data.message || 'Notice published successfully!'}${audienceNote}`)
        // Refresh live search if query exists
        if (query.trim()) {
          executeSearch(query)
        }
      } else {
        const errData = await res.json().catch(() => ({}))
        setPublishStatus(errData.detail || 'Upload failed. Please check backend.')
      }
    } catch {
      setPublishStatus('Server unreachable. Make sure backend is running on port 8000.')
    } finally {
      setPublishUploading(false)
      setTimeout(() => {
        setShowPublishModal(false)
        setPublishStatus(null)
        setPublishTitle('')
        setPublishDesc('')
        setPublishFile(null)
        setPublishRawText('')
        setImagePreviewUrl(null)
        setPublishType('file')
        setPublishAudienceMode('auto')
        setPublishTargetBranch('ALL')
        setPublishTargetYear('ALL')
        setPublishTargetSection('ALL')
      }, 2200)
    }
  }

  // ==================== CUSTOM SHORTCUTS HANDLERS ====================
  const handleAddCustomShortcut = (e: React.FormEvent) => {
    e.preventDefault()
    const name = newShortcutName.trim()
    let url = newShortcutUrl.trim()
    if (!name || !url) return

    const updated = [...customShortcuts, { name, url }]
    setCustomShortcuts(updated)
    try {
      localStorage.setItem('vaivi_custom_shortcuts', JSON.stringify(updated))
    } catch {}

    setShowAddShortcutModal(false)
    setNewShortcutName('')
    setNewShortcutUrl('')
  }

  const handleDeleteCustomShortcut = (indexToDelete: number) => {
    const updated = customShortcuts.filter((_, idx) => idx !== indexToDelete)
    setCustomShortcuts(updated)
    try {
      localStorage.setItem('vaivi_custom_shortcuts', JSON.stringify(updated))
    } catch {}
  }

  const handleCustomShortcutClick = (url: string) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      window.open(url, '_blank', 'noopener,noreferrer')
    } else {
      executeSearch(url)
    }
  }

  // ==================== SUGGESTIONS FETCHER ====================
  useEffect(() => {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) {
      setSuggestions([])
      setShowSuggestions(false)
      return
    }

    const controller = new AbortController()
    const timer = setTimeout(async () => {
      let fetchedMatches: string[] = []
      try {
        const res = await fetch(`${API_BASE}/suggestions?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal
        })
        if (res.ok) {
          const data = await res.json()
          if (Array.isArray(data) && data.length > 0) {
            fetchedMatches = data
          }
        }
      } catch {
        // Backend suggestions fallback
      }

      if (fetchedMatches.length === 0) {
        fetchedMatches = Array.from(new Set([
          ...recentSearches.filter(s => s.toLowerCase().includes(trimmed)),
          ...DEFAULT_SUGGESTIONS.filter(s => s.toLowerCase().includes(trimmed))
        ])).slice(0, 8)
      }

      setSuggestions(fetchedMatches)
      // Strictly only display suggestions dropdown if user is actively focused on input!
      if (isInputFocused && fetchedMatches.length > 0) {
        setShowSuggestions(true)
      }
    }, 120)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, recentSearches, isInputFocused])

  // ==================== SEARCH EXECUTION ====================
  const executeSearch = async (
    searchQuery?: string,
    categoryFilter: string = selectedCategory,
    scopeOverride?: 'my_stream' | 'campus_hub'
  ) => {
    const q = (searchQuery !== undefined ? searchQuery : query).trim()
    if (!q) return

    const effectiveScope = scopeOverride ?? 'campus_hub'
    setIsLatestMode(false)
    setFeedScope(effectiveScope)
    setQuery(q)
    setSelectedCategory(categoryFilter)
    setIsInputFocused(false)
    setShowSuggestions(false)
    inputRef.current?.blur()
    setActiveSuggestionIndex(-1)
    setLoading(true)
    setView('results')

    const updated = [q, ...recentSearches.filter(s => s.toLowerCase() !== q.toLowerCase())].slice(0, 15)
    setRecentSearches(updated)
    try {
      localStorage.setItem('vaivi_recent_searches', JSON.stringify(updated))
      fetch(`${API_BASE}/suggestions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q })
      }).catch(() => {})
    } catch {}

    const startTime = performance.now()

    try {
      const res = await fetch(
        `${API_BASE}/search?q=${encodeURIComponent(q)}&category=${encodeURIComponent(categoryFilter)}&scope=${encodeURIComponent(effectiveScope)}`,
        {
          credentials: 'include'
        }
      )
      if (res.ok) {
        const data: SearchResponse = await res.json()
        if (data && Array.isArray(data.documents)) {
          setResults(data.documents)
          setSearchSuggestion(data.suggestion || null)
          setBackendSource('fastapi')
          setSearchTime(Number(((performance.now() - startTime) / 1000).toFixed(2)))
          setLoading(false)
          return
        }
      } else if (res.status === 401) {
        // Backend says unauthorized (user must sign in)
        setResults([])
        setBackendSource('fastapi')
        setSearchTime(Number(((performance.now() - startTime) / 1000).toFixed(2)))
        setLoading(false)
        return
      }
    } catch {
      // Backend is not reachable (offline)
    }

    setBackendSource('preview')
    setResults(DEFAULT_CAMPUS_DOCS)
    setSearchTime(Number(((performance.now() - startTime) / 1000).toFixed(2)))
    setLoading(false)
  }

  // ==================== LATEST CIRCULARS FEED ====================
  const fetchLatestCirculars = async (
    categoryFilter: string = 'ALL',
    scopeOverride: 'my_stream' | 'campus_hub' = 'my_stream'
  ) => {
    setSelectedCategory(categoryFilter)
    setFeedScope(scopeOverride)
    setIsLatestMode(true)
    setShowSuggestions(false)
    setActiveSuggestionIndex(-1)
    setLoading(true)
    setView('results')

    const startTime = performance.now()

    try {
      const res = await fetch(
        `${API_BASE}/documents/latest?category=${encodeURIComponent(categoryFilter)}&scope=${encodeURIComponent(scopeOverride)}&limit=7`,
        {
          credentials: 'include'
        }
      )
      if (res.ok) {
        const data = await res.json()
        if (data && Array.isArray(data.documents)) {
          setResults(data.documents)
          setSearchSuggestion(null)
          setBackendSource('fastapi')
          setSearchTime(Number(((performance.now() - startTime) / 1000).toFixed(2)))
          setLoading(false)
          return
        }
      } else if (res.status === 401) {
        setResults([])
        setBackendSource('fastapi')
        setSearchTime(Number(((performance.now() - startTime) / 1000).toFixed(2)))
        setLoading(false)
        return
      }
    } catch {
      // Backend is not reachable (offline)
    }

    setBackendSource('preview')
    setResults(DEFAULT_CAMPUS_DOCS)
    setSearchTime(Number(((performance.now() - startTime) / 1000).toFixed(2)))
    setLoading(false)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || suggestions.length === 0) {
      if (e.key === 'Enter') {
        executeSearch()
      }
      return
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveSuggestionIndex(prev => (prev < suggestions.length - 1 ? prev + 1 : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveSuggestionIndex(prev => (prev > 0 ? prev - 1 : suggestions.length - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (activeSuggestionIndex >= 0 && activeSuggestionIndex < suggestions.length) {
        executeSearch(suggestions[activeSuggestionIndex])
      } else {
        executeSearch()
      }
    } else if (e.key === 'Escape') {
      setShowSuggestions(false)
    }
  }

  const handleTabChange = (cat: string) => {
    setSelectedCategory(cat)
    if (isLatestMode) {
      fetchLatestCirculars(cat, feedScope)
    } else {
      executeSearch(query, cat, feedScope)
    }
  }

  const handleScopeChange = (nextScope: 'my_stream' | 'campus_hub') => {
    setFeedScope(nextScope)
    if (isLatestMode) {
      fetchLatestCirculars(selectedCategory, nextScope)
    } else {
      executeSearch(query, selectedCategory, nextScope)
    }
  }

  const resetToHome = () => {
    setView('home')
    setQuery('')
    setShowSuggestions(false)
    setResults([])
    setTimeout(() => inputRef.current?.focus(), 50)
  }

  const renderHighlightedSnippet = (text: string | undefined | null, searchQuery: string) => {
    if (!text) return ''
    if (!searchQuery.trim()) return text
    const words = searchQuery.trim().split(/\s+/).filter(w => w.length > 2)
    if (words.length === 0) return text

    const regex = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
    const parts = text.split(regex)
    return parts.map((part, i) =>
      regex.test(part) ? <mark key={i}>{part}</mark> : part
    )
  }

  // ==================== RENDER VIEWS ====================
  return (
    <div>
      {/* ==================== VIEW 1: SIGN IN PAGE (USER & ADMIN) ==================== */}
      {view === 'login' && (
        <div className="auth-page fade-in">
          <div className="auth-card">
            <div className="auth-logo-center">
              {renderBrandLogo('campus-logo', resetToHome)}
            </div>

            <h2 className="auth-title">Sign in</h2>
            <p className="auth-subtitle">to continue to Vaivi College Engine</p>

            {/* Login Tabs: Student/Faculty vs College Admin */}
            <div className="auth-tabs">
              <div
                className={`auth-tab ${loginTab === 'user' ? 'active' : ''}`}
                onClick={() => { setLoginTab('user'); setLoginError(null); }}
              >
                Student / Faculty
              </div>
              <div
                className={`auth-tab ${loginTab === 'admin' ? 'active' : ''}`}
                onClick={() => { setLoginTab('admin'); setLoginError(null); }}
              >
                College Admin
              </div>
            </div>

            {loginSuccessMsg && <div className="auth-alert-success">{loginSuccessMsg}</div>}
            {loginError && <div className="auth-alert-error">{loginError}</div>}

            {/* TAB 1: Student / Faculty Login */}
            {loginTab === 'user' && (
              <form onSubmit={handleUserLogin}>
                <div className="auth-field">
                  <label>College Code</label>
                  <input
                    type="text"
                    required
                    placeholder="Enter College Code (e.g. VITS)"
                    value={loginCollegeCode}
                    onChange={(e) => setLoginCollegeCode(e.target.value.toUpperCase())}
                  />
                </div>

                <div className="auth-field">
                  <label>Email address</label>
                  <input
                    type="email"
                    required
                    placeholder="student@campus.edu or faculty@college.edu"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    autoFocus
                  />
                </div>

                <div className="auth-field">
                  <label>Password</label>
                  <div className="password-input-wrapper">
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      required
                      placeholder="••••••••"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="pwd-toggle-btn"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                    >
                      {showLoginPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>

                <div className="auth-bottom-bar">
                  <span className="auth-switch-link" onClick={() => { setView('signup'); setSignupError(null); setLoginSuccessMsg(null); }}>
                    Create account
                  </span>

                  <button type="submit" className="auth-submit-btn" disabled={loginSubmitting}>
                    {loginSubmitting ? 'Signing in...' : 'Sign in'}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 2: College Admin Login */}
            {loginTab === 'admin' && (
              <form onSubmit={handleAdminLogin}>
                <div className="auth-field">
                  <label>College Code</label>
                  <input
                    type="text"
                    required
                    placeholder="Enter College Code (e.g. VITS)"
                    value={loginCollegeCode}
                    onChange={(e) => setLoginCollegeCode(e.target.value.toUpperCase())}
                    autoFocus
                  />
                </div>

                <div className="auth-field">
                  <label>Admin Password</label>
                  <div className="password-input-wrapper">
                    <input
                      type={showAdminPassword ? 'text' : 'password'}
                      required
                      placeholder="Enter College Admin master password"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="pwd-toggle-btn"
                      onClick={() => setShowAdminPassword(!showAdminPassword)}
                    >
                      {showAdminPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <small style={{ color: '#70757a', fontSize: '11px', marginTop: '4px', display: 'block' }}>
                    Assigned by developer when onboarding your college
                  </small>
                </div>

                <div className="auth-bottom-bar">
                  <span className="auth-switch-link" onClick={() => setLoginTab('user')}>
                    ← Back to User Login
                  </span>

                  <button type="submit" className="auth-submit-btn" disabled={loginSubmitting}>
                    {loginSubmitting ? 'Verifying...' : 'Admin Sign in'}
                  </button>
                </div>
              </form>
            )}

            <span className="auth-back-link" onClick={resetToHome}>
              ← Back to Search
            </span>
          </div>
        </div>
      )}

      {/* ==================== VIEW 2: MULTI-TENANT SIGN UP PAGE ==================== */}
      {view === 'signup' && (
        <div className="auth-page fade-in">
          <div className="auth-card">
            <div className="auth-logo-center">
              {renderBrandLogo('campus-logo', resetToHome)}
            </div>

            <h2 className="auth-title">Create your Campus Account</h2>
            <p className="auth-subtitle">Multi-tenant student & faculty registration</p>

            {signupSuccessMsg && <div className="auth-alert-success">{signupSuccessMsg}</div>}
            {signupError && <div className="auth-alert-error">{signupError}</div>}

            <form onSubmit={handleSignup}>
              {/* Full Name */}
              <div className="auth-field">
                <label>Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Aravind / Sowjanya Ma'am"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  autoFocus
                />
              </div>

              {/* College Code */}
              <div className="auth-field">
                <label>College Code</label>
                <input
                  type="text"
                  required
                  placeholder="Enter College Code (e.g. VITS)"
                  value={signupCollegeCode}
                  onChange={(e) => setSignupCollegeCode(e.target.value.toUpperCase())}
                />
                <small style={{ color: '#70757a', fontSize: '11px', marginTop: '2px', display: 'block' }}>
                  Provided by your college management
                </small>
              </div>

              {/* Email Address with Verify Email button */}
              <div className="auth-field">
                <label>Email Address</label>
                <div className="email-input-group">
                  <input
                    type="email"
                    required
                    placeholder="student@gmail.com or faculty@college.edu"
                    value={signupEmail}
                    onChange={(e) => {
                      setSignupEmail(e.target.value)
                      if (otpVerified || otpSent) {
                        setOtpVerified(false)
                        setOtpSent(false)
                        setSignupOtpDigits(['', '', '', '', '', ''])
                        setOtpStatusMsg(null)
                        setOtpErrorMsg(null)
                      }
                    }}
                    disabled={otpVerified}
                  />
                  <button
                    type="button"
                    className={`verify-email-btn ${otpVerified ? 'verified' : ''}`}
                    onClick={handleSendOtp}
                    disabled={otpSending || otpVerified || resendCooldown > 0}
                  >
                    {otpVerified
                      ? '✓ Verified'
                      : otpSending
                      ? 'Sending...'
                      : otpSent
                      ? (resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend Code')
                      : 'Verify Email'}
                  </button>
                </div>
              </div>

              {/* 6-Digit OTP Section (Appears after clicking Verify Email) */}
              {otpSent && (
                <div className="otp-verification-section fade-in">
                  {otpStatusMsg && <div className="otp-message-banner">{otpStatusMsg}</div>}
                  {otpErrorMsg && <div className="auth-alert-error" style={{ marginBottom: '10px' }}>{otpErrorMsg}</div>}

                  {!otpVerified && (
                    <>
                      <label style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
                        Enter 6-Digit Verification Code:
                      </label>
                      <div className="otp-boxes-container">
                        {signupOtpDigits.map((digit, idx) => (
                          <input
                            key={idx}
                            ref={(el) => { otpInputRefs.current[idx] = el; }}
                            type="text"
                            inputMode="numeric"
                            maxLength={1}
                            className="otp-digit-box"
                            value={digit}
                            onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                            onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                            autoFocus={idx === 0}
                          />
                        ))}
                      </div>
                      <div className="otp-actions-row">
                        <span style={{ fontSize: '12px', color: '#64748b' }}>
                          Didn't receive code?{' '}
                          {resendCooldown > 0 ? (
                            <span>Resend in {resendCooldown}s</span>
                          ) : (
                            <span className="otp-resend-link" onClick={handleSendOtp}>
                              Click to resend
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          className="otp-confirm-btn"
                          onClick={() => {
                            const code = signupOtpDigits.join('')
                            if (code.length === 6) {
                              setOtpVerified(true)
                              setOtpStatusMsg('✅ Email verified successfully! Now set your password below.')
                              setOtpErrorMsg(null)
                            } else {
                              setOtpErrorMsg('Please enter all 6 digits of the OTP code.')
                            }
                          }}
                        >
                          Confirm OTP
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Password with Hide / Show toggle */}
              <div className="auth-field">
                <label>Password</label>
                <div className="password-input-wrapper">
                  <input
                    type={showSignupPassword ? 'text' : 'password'}
                    required
                    placeholder="At least 6 characters"
                    value={signupPassword}
                    onChange={(e) => setSignupPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pwd-toggle-btn"
                    onClick={() => setShowSignupPassword(!showSignupPassword)}
                  >
                    {showSignupPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              {/* Role Selection: Student vs Faculty */}
              <div className="auth-field">
                <label>I am a</label>
                <div className="role-selector">
                  <div
                    className={`role-pill ${signupRole === 'student' ? 'selected' : ''}`}
                    onClick={() => setSignupRole('student')}
                  >
                    🎓 Student
                  </div>
                  <div
                    className={`role-pill ${signupRole === 'faculty' ? 'selected' : ''}`}
                    onClick={() => setSignupRole('faculty')}
                  >
                    👨‍🏫 Faculty
                  </div>
                </div>
              </div>

              {/* Dynamic Student Academic Profile (Branch / Year / Section) */}
              {signupRole === 'student' && (
                <div className="auth-field fade-in" style={{ background: '#f8fafd', padding: '12px', borderRadius: '6px', border: '1px solid #d2e3fc' }}>
                  <label style={{ color: '#1a73e8', fontWeight: 600, marginBottom: '8px' }}>
                    Academic Stream (Personalizes Your Feed & Alerts)
                  </label>
                  <div className="student-stream-grid">
                    <div>
                      <small style={{ color: '#5f6368', fontSize: '11px', display: 'block', marginBottom: '4px' }}>Branch</small>
                      <select
                        className="auth-select"
                        value={signupBranch}
                        onChange={(e) => setSignupBranch(e.target.value)}
                      >
                        {BRANCH_OPTIONS.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <small style={{ color: '#5f6368', fontSize: '11px', display: 'block', marginBottom: '4px' }}>Year</small>
                      <select
                        className="auth-select"
                        value={signupYear}
                        onChange={(e) => setSignupYear(e.target.value)}
                      >
                        {YEAR_OPTIONS.map((y) => (
                          <option key={y.value} value={y.value}>{y.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <small style={{ color: '#5f6368', fontSize: '11px', display: 'block', marginBottom: '4px' }}>Section (Opt.)</small>
                      <select
                        className="auth-select"
                        value={signupSection}
                        onChange={(e) => setSignupSection(e.target.value)}
                      >
                        {SECTION_OPTIONS.map((sec) => (
                          <option key={sec} value={sec}>{sec === 'ALL' ? 'Any / None' : `Sec ${sec}`}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Dynamic Faculty Code Tab (Only shows when role is Faculty) */}
              {signupRole === 'faculty' && (
                <div className="auth-field fade-in" style={{ background: '#f8f9fa', padding: '12px', borderRadius: '6px', border: '1px solid #dadce0' }}>
                  <label style={{ color: '#1a73e8', fontWeight: 600 }}>Faculty Code / Employee ID</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 528"
                    value={signupFacultyCode}
                    onChange={(e) => setSignupFacultyCode(e.target.value)}
                  />
                  <small style={{ color: '#5f6368', fontSize: '12px', marginTop: '4px', display: 'block' }}>
                    ℹ️ Verification request will be sent to your College Admin to verify this ID.
                  </small>
                </div>
              )}

              <div className="auth-bottom-bar" style={{ marginTop: '20px' }}>
                <span className="auth-switch-link" onClick={() => { setView('login'); setLoginError(null); }}>
                  Sign in instead
                </span>

                <button type="submit" className="auth-submit-btn" disabled={signupSubmitting}>
                  {signupSubmitting
                    ? 'Submitting...'
                    : signupRole === 'faculty'
                    ? 'Send Request to Admin'
                    : 'Create account'}
                </button>
              </div>
            </form>

            <span className="auth-back-link" onClick={resetToHome}>
              ← Back to Search
            </span>
          </div>
        </div>
      )}

      {/* ==================== VIEW 3: COLLEGE ADMIN DASHBOARD ==================== */}
      {view === 'admin' && (
        <div className="admin-dashboard-page fade-in">
          {/* Header Card */}
          <div className="admin-header-card">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '24px' }}>🏛️</span>
                <h1 style={{ fontSize: '22px', fontWeight: 600, color: '#202124', margin: 0 }}>
                  {currentUser?.college_code || 'College'} Admin Portal
                </h1>
              </div>
              <p style={{ margin: '4px 0 0 0', color: '#5f6368', fontSize: '13px' }}>
                Faculty Verification & Tenant Governance • College Code: <strong>{currentUser?.college_code}</strong>
              </p>
            </div>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                type="button"
                className="google-btn"
                onClick={() => setView('home')}
              >
                Go to Search
              </button>
              <button
                type="button"
                className="user-signout-btn"
                style={{ padding: '8px 16px', background: '#f1f3f4', borderRadius: '4px' }}
                onClick={handleLogout}
              >
                Sign out
              </button>
            </div>
          </div>

          {/* Table Card */}
          <div className="admin-table-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#202124', margin: 0 }}>
                  Faculty Account Verification Requests ({pendingFaculty.length})
                </h2>
                <p style={{ margin: '4px 0 0 0', color: '#70757a', fontSize: '13px' }}>
                  Verify that the faculty name matches their official faculty ID before approving.
                </p>
              </div>

              <button
                type="button"
                className="google-btn"
                style={{ fontSize: '12px', padding: '6px 12px' }}
                onClick={() => fetchPendingFaculty(currentUser?.college_code)}
              >
                🔄 Refresh
              </button>
            </div>

            {adminActionMsg && (
              <div className="auth-alert-success" style={{ marginTop: '16px' }}>
                {adminActionMsg}
              </div>
            )}

            {pendingLoading && (
              <div style={{ padding: '16px 0', textAlign: 'center', color: '#1a73e8', fontSize: '14px' }}>
                ⏳ Connecting to backend & checking faculty verification list...
              </div>
            )}

            {pendingError && (
              <div className="auth-alert-error" style={{ marginTop: '16px' }}>
                ⚠️ {pendingError} (Make sure you are logged in as College Admin)
              </div>
            )}

            {pendingFaculty.length === 0 ? (
              <div style={{ padding: '48px 0', textAlign: 'center', color: '#5f6368' }}>
                <span style={{ fontSize: '36px', display: 'block', marginBottom: '8px' }}>✅</span>
                <p style={{ fontSize: '15px', fontWeight: 500 }}>No pending faculty verification requests.</p>
                <p style={{ fontSize: '13px', color: '#70757a' }}>All faculty members for {currentUser?.college_code} are verified!</p>
              </div>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Faculty Name</th>
                    <th>Faculty ID / Code</th>
                    <th>Email</th>
                    <th>College</th>
                    <th>Requested</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingFaculty.map((faculty) => (
                    <tr key={faculty.id}>
                      <td>
                        <strong>{faculty.name}</strong>
                      </td>
                      <td>
                        <span style={{ background: '#e8f0fe', color: '#1a73e8', padding: '3px 8px', borderRadius: '4px', fontWeight: 600, fontSize: '13px' }}>
                          {faculty.faculty_code}
                        </span>
                      </td>
                      <td>{faculty.email}</td>
                      <td>{faculty.college_code}</td>
                      <td style={{ color: '#70757a', fontSize: '13px' }}>{faculty.created_at}</td>
                      <td>
                        <button
                          type="button"
                          className="btn-approve"
                          onClick={() => handleApproveFaculty(faculty.id, faculty.name)}
                        >
                          ✓ Accept
                        </button>
                        <button
                          type="button"
                          className="btn-reject"
                          onClick={() => handleRejectFaculty(faculty.id, faculty.name)}
                        >
                          ✕ Reject
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ==================== VIEW 4: GOOGLE SEARCH HOMEPAGE ==================== */}
      {view === 'home' && (
        <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
          {/* Top Bar */}
          <header className="google-header">
            <a href="#circulars" className="google-nav-link" onClick={(e) => { e.preventDefault(); fetchLatestCirculars('OFFICIAL CIRCULARS') }}>Circulars</a>
            <a href="#timetables" className="google-nav-link" onClick={(e) => { e.preventDefault(); fetchLatestCirculars('TIMETABLES') }}>Timetables</a>
            <a href="#academics" className="google-nav-link" onClick={(e) => { e.preventDefault(); fetchLatestCirculars('ACADEMICS') }}>Academics</a>

            {currentUser && (
              <button
                type="button"
                className="google-nav-link"
                onClick={togglePushNotification}
                disabled={pushLoading}
                title={pushSubscribed ? 'Notifications enabled for this device' : 'Enable notifications for college circulars'}
                style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                {pushLoading ? '⏳...' : pushSubscribed ? '🔔 Alerts On' : '🔔 Alerts'}
              </button>
            )}

            {/* Authentication Top Bar Controls */}
            {currentUser ? (
              <div className="user-badge-container">
                {currentUser.role === 'admin' ? (
                  <button
                    type="button"
                    className="google-btn"
                    style={{ fontSize: '12px', padding: '6px 12px' }}
                    onClick={() => setView('admin')}
                  >
                    ⚙️ Admin Portal ({currentUser.college_code})
                  </button>
                ) : (
                  <div className="user-badge-pill" title={`Logged in as ${currentUser.email} (${currentUser.college_code})`}>
                    <div className="google-avatar">{currentUser.name.charAt(0).toUpperCase()}</div>
                    <span>
                      {currentUser.name} (
                      {currentUser.role === 'faculty'
                        ? 'Faculty'
                        : currentUser.branch && currentUser.branch !== 'ALL' && currentUser.year && currentUser.year !== 'ALL'
                        ? `Yr ${currentUser.year} ${currentUser.branch}`
                        : 'Student'}
                      )
                    </span>
                  </div>
                )}
                <button type="button" className="user-signout-btn" onClick={handleLogout}>
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="google-signin-btn"
                onClick={() => { setView('login'); setLoginError(null); setLoginSuccessMsg(null); }}
              >
                Sign in
              </button>
            )}
          </header>

          {/* Centered CampusIQ Search Hero */}
          <main className="home-container">
            {/* Vaivi College Engine Logo */}
            {renderBrandLogo('campus-logo', resetToHome)}
            <div className="campus-badge">
              {currentUser?.college_code ? `${currentUser.college_code} Knowledge & Document Retrieval Engine` : 'Knowledge & Document Retrieval Engine'}
            </div>

            {/* Google Pill Search Bar */}
            <div className="search-box-wrapper" ref={searchBoxRef}>
              <div className={`search-bar ${showSuggestions && suggestions.length > 0 ? 'has-dropdown' : ''}`}>
                <span className="search-icon-left">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </span>

                <input
                  ref={inputRef}
                  type="text"
                  className="search-input"
                  placeholder="Search Vaivi College Engine or campus circulars (e.g. mid-exam timetable, fee dates)..."
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setIsInputFocused(true)
                    if (e.target.value.trim()) {
                      setShowSuggestions(true)
                    } else {
                      setShowSuggestions(false)
                    }
                  }}
                  onFocus={() => {
                    setIsInputFocused(true)
                    if (query.trim() && suggestions.length > 0) setShowSuggestions(true)
                  }}
                  onBlur={() => {
                    setTimeout(() => {
                      setIsInputFocused(false)
                      setShowSuggestions(false)
                    }, 200)
                  }}
                  onKeyDown={handleKeyDown}
                  autoFocus
                />

                <div className="search-actions-right">
                  {query && (
                    <button type="button" className="clear-btn" onClick={() => { setQuery(''); setSuggestions([]); setShowSuggestions(false) }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  )}
                  <span className="ai-mode-pill">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                    IR Mode
                  </span>
                </div>
              </div>

              {/* Suggestions Dropdown */}
              {showSuggestions && suggestions.length > 0 && (
                <ul className="suggestions-dropdown fade-in">
                  {suggestions.map((item, index) => {
                    const isRecent = recentSearches.includes(item)
                    return (
                      <li
                        key={index}
                        className={`suggestion-item ${index === activeSuggestionIndex ? 'active' : ''}`}
                        onClick={() => executeSearch(item)}
                      >
                        <span className="suggestion-icon">
                          {isRecent ? (
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <circle cx="12" cy="12" r="10" />
                              <polyline points="12 6 12 12 16 14" />
                            </svg>
                          ) : (
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <circle cx="11" cy="11" r="8" />
                              <line x1="21" y1="21" x2="16.65" y2="16.65" />
                            </svg>
                          )}
                        </span>
                        <span className="suggestion-text">{item}</span>
                        {isRecent && <span className="recent-badge">Recent</span>}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            {/* Buttons */}
            <div className="home-buttons">
              <button type="button" className="google-btn" onClick={() => executeSearch()}>
                Vaivi Search
              </button>
              <button type="button" className="google-btn" onClick={() => fetchLatestCirculars('ALL')}>
                Latest Circulars
              </button>
            </div>

            {/* Campus Shortcuts Grid (Exams, Fees, Syllabus, Events + Custom Shortcuts + Add Shortcut) */}
            <div className="shortcuts-grid">
              {/* 1. Exams */}
              <div className="shortcut-item" onClick={() => fetchLatestCirculars('TIMETABLES')}>
                <div className="shortcut-circle" style={{ color: '#1a73e8' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="16" y1="2" x2="16" y2="6"></line>
                    <line x1="8" y1="2" x2="8" y2="6"></line>
                    <line x1="3" y1="10" x2="21" y2="10"></line>
                  </svg>
                </div>
                <span className="shortcut-title">Exams</span>
              </div>

              {/* 2. Fees */}
              <div className="shortcut-item" onClick={() => fetchLatestCirculars('OFFICIAL CIRCULARS')}>
                <div className="shortcut-circle" style={{ color: '#ea4335' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                    <line x1="6" y1="8" x2="10" y2="8" />
                    <line x1="6" y1="12" x2="18" y2="12" />
                  </svg>
                </div>
                <span className="shortcut-title">Fees</span>
              </div>

              {/* 3. Syllabus */}
              <div className="shortcut-item" onClick={() => fetchLatestCirculars('ACADEMICS')}>
                <div className="shortcut-circle" style={{ color: '#34a853' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                  </svg>
                </div>
                <span className="shortcut-title">Syllabus</span>
              </div>

              {/* 4. Events */}
              <div className="shortcut-item" onClick={() => fetchLatestCirculars('EVENTS & OPPORTUNITIES')}>
                <div className="shortcut-circle" style={{ color: '#fbbc05' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                </div>
                <span className="shortcut-title">Events</span>
              </div>

              {/* 5. Custom Shortcuts */}
              {customShortcuts.map((s, idx) => (
                <div key={idx} className="shortcut-item custom-shortcut-item" onClick={() => handleCustomShortcutClick(s.url)}>
                  <button
                    type="button"
                    className="shortcut-delete-btn"
                    title="Remove shortcut"
                    onClick={(e) => {
                      e.stopPropagation()
                      handleDeleteCustomShortcut(idx)
                    }}
                  >
                    ✕
                  </button>
                  <div className="shortcut-circle" style={{ color: '#1a73e8', backgroundColor: '#e8f0fe' }}>
                    <span style={{ fontSize: '15px', fontWeight: 600 }}>
                      {s.name.charAt(0).toUpperCase()}
                    </span>
                  </div>
                  <span className="shortcut-title" title={s.name}>{s.name}</span>
                </div>
              ))}

              {/* 6. Chrome-Style Add Shortcut Button */}
              <div className="shortcut-item" onClick={() => setShowAddShortcutModal(true)}>
                <div className="shortcut-circle add-shortcut-circle">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="12" y1="5" x2="12" y2="19"></line>
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                  </svg>
                </div>
                <span className="shortcut-title">Add shortcut</span>
              </div>
            </div>
          </main>
        </div>
      )}

      {/* ==================== VIEW 5: SEARCH RESULTS PAGE ==================== */}
      {view === 'results' && (
        <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
          {/* Persistent Sticky Top Header */}
          <header className="results-header">
            <div className="results-top-row">
              {/* Logo */}
              {renderBrandLogo('results-logo', resetToHome)}

              {/* Top Search Bar */}
              <div className="results-search-wrapper" ref={searchBoxRef}>
                <div className={`results-search-bar ${showSuggestions && suggestions.length > 0 ? 'has-dropdown' : ''}`}>
                  <input
                    type="text"
                    className="search-input"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value)
                      setIsInputFocused(true)
                      if (e.target.value.trim()) {
                        setShowSuggestions(true)
                      } else {
                        setShowSuggestions(false)
                      }
                    }}
                    onFocus={() => {
                      setIsInputFocused(true)
                      if (query.trim() && suggestions.length > 0) setShowSuggestions(true)
                    }}
                    onBlur={() => {
                      setTimeout(() => {
                        setIsInputFocused(false)
                        setShowSuggestions(false)
                      }, 200)
                    }}
                    onKeyDown={handleKeyDown}
                    placeholder="Search campus documents..."
                  />

                  {query && (
                    <button type="button" className="clear-btn" onClick={() => { setQuery(''); setSuggestions([]) }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  )}

                  <button type="button" style={{ color: '#1a73e8', padding: '0 8px' }} onClick={() => executeSearch()}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                  </button>
                </div>

                {showSuggestions && suggestions.length > 0 && (
                  <ul className="suggestions-dropdown fade-in">
                    {suggestions.map((item, index) => (
                      <li
                        key={index}
                        className={`suggestion-item ${index === activeSuggestionIndex ? 'active' : ''}`}
                        onClick={() => executeSearch(item)}
                      >
                        <span className="suggestion-icon">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle cx="11" cy="11" r="8" />
                            <line x1="21" y1="21" x2="16.65" y2="16.65" />
                          </svg>
                        </span>
                        <span className="suggestion-text">{item}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Right Auth Controls on Results Header */}
              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px' }}>
                {currentUser && (
                  <button
                    type="button"
                    className="google-nav-link"
                    onClick={togglePushNotification}
                    disabled={pushLoading}
                    title={pushSubscribed ? 'Notifications enabled for this device' : 'Enable notifications for college circulars'}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    {pushLoading ? '⏳...' : pushSubscribed ? '🔔 Alerts On' : '🔔 Alerts'}
                  </button>
                )}
                {currentUser ? (
                  <div className="user-badge-container">
                    <div className="user-badge-pill" title={`Logged in as ${currentUser.email}`}>
                      <div className="google-avatar">{currentUser.name.charAt(0).toUpperCase()}</div>
                      <span>
                        {currentUser.name}
                        {currentUser.role === 'student' && currentUser.branch && currentUser.branch !== 'ALL' && currentUser.year && currentUser.year !== 'ALL'
                          ? ` • Yr ${currentUser.year} ${currentUser.branch}`
                          : ''}
                      </span>
                    </div>
                    <button type="button" className="user-signout-btn" onClick={handleLogout}>
                      Sign out
                    </button>
                  </div>
                ) : (
                  <button type="button" className="google-signin-btn" onClick={() => { setView('login'); setLoginError(null); setLoginSuccessMsg(null); }}>
                    Sign in
                  </button>
                )}
              </div>
            </div>

            {/* Dual-Feed Scope Switcher (My Stream vs Campus-Wide Hub) */}
            <div className="scope-switcher-row">
              <button
                type="button"
                className={`scope-pill ${feedScope === 'my_stream' ? 'active' : ''}`}
                onClick={() => handleScopeChange('my_stream')}
              >
                🎯 My Stream
                {currentUser?.role === 'student' && currentUser.branch && currentUser.branch !== 'ALL' && currentUser.year && currentUser.year !== 'ALL'
                  ? ` (${currentUser.year}${currentUser.year === '1' ? 'st' : currentUser.year === '2' ? 'nd' : currentUser.year === '3' ? 'rd' : 'th'} Yr ${currentUser.branch})`
                  : ''}
              </button>
              <button
                type="button"
                className={`scope-pill ${feedScope === 'campus_hub' ? 'active' : ''}`}
                onClick={() => handleScopeChange('campus_hub')}
              >
                🌐 Campus-Wide Hub
              </button>
            </div>

            {/* Category Navigation Tabs */}
            <div className="category-tabs">
              {CANONICAL_TABS.map((cat) => (
                <div
                  key={cat}
                  className={`category-tab ${selectedCategory === cat ? 'active' : ''}`}
                  onClick={() => handleTabChange(cat)}
                >
                  {cat}
                </div>
              ))}
            </div>
          </header>

          {/* Results Main Body */}
          <main className="results-container">
            <div className="results-stats-row">
              <span>
                {isLatestMode
                  ? `${feedScope === 'my_stream' ? 'My Stream' : 'Campus-Wide Hub'} • ${selectedCategory === 'ALL' ? 'recent circulars' : selectedCategory.toLowerCase()} (${results.length} notices)`
                  : `${feedScope === 'my_stream' ? 'My Stream • ' : ''}About ${results.length} results (${searchTime} seconds)`
                }
              </span>

              {backendSource === 'fastapi' ? (
                <span className="backend-badge connected" title="Results served from live FastAPI endpoint">
                  ● FastAPI IR Engine Live
                </span>
              ) : (
                <span className="backend-badge listening" title="FastAPI /search not yet connected. Ready for your Python backend!">
                  ⚡ Ready for FastAPI IR (Listening on :8000/search)
                </span>
              )}
            </div>

            {/* Google-Style Spell Correction Suggestion Banner */}
            {searchSuggestion && (
              <div className="search-suggestion-bar fade-in">
                <span>Showing results for </span>
                <strong
                  className="suggestion-link"
                  onClick={() => {
                    setQuery(searchSuggestion)
                    executeSearch(searchSuggestion)
                  }}
                >
                  {searchSuggestion}
                </strong>
                <span style={{ color: '#70757a', marginLeft: '8px' }}>
                  • Search instead for{' '}
                  <span
                    style={{ textDecoration: 'underline', cursor: 'pointer', color: '#1a73e8' }}
                    onClick={() => {
                      setSearchSuggestion(null)
                      executeSearch(query)
                    }}
                  >
                    {query}
                  </span>
                </span>
              </div>
            )}

            {loading ? (
              <div style={{ padding: '40px 0', color: '#5f6368', fontSize: '15px' }}>
                {isLatestMode ? 'Fetching latest campus circulars...' : 'Searching documents via Information Retrieval Index...'}
              </div>
            ) : results.length === 0 ? (
              <div style={{ padding: '40px 0', color: '#5f6368' }}>
                {isLatestMode ? (
                  <>
                    <h3>No recent notices published under "{selectedCategory}" yet.</h3>
                    <p style={{ marginTop: '8px', fontSize: '14px' }}>
                      • Try selecting the <strong style={{ color: '#1a73e8', cursor: 'pointer' }} onClick={() => handleTabChange('ALL')}>ALL</strong> tab to see all recent notices.
                      <br />• Faculty members can publish new circulars using the <strong>+ Publish Circular</strong> button.
                    </p>
                  </>
                ) : (
                  <>
                    <h3>No documents matched your query "{query}" in {selectedCategory}.</h3>
                    <p style={{ marginTop: '8px', fontSize: '14px' }}>
                      Suggestions:
                      <br />• Try searching in the <strong style={{ color: '#1a73e8', cursor: 'pointer' }} onClick={() => handleTabChange('ALL')}>ALL</strong> tab.
                      <br />• Make sure all words are spelled correctly.
                      <br />• Try different keywords like "mid exam", "fees", or "attendance".
                    </p>
                  </>
                )}
              </div>
            ) : (
              results.map((doc) => {
                const siteTitle = doc.breadcrumb ? doc.breadcrumb.split('›')[0].trim() : (doc.college_code || 'Vaivi College Engine')
                const displayUrl = doc.url || `campus.edu › ${doc.college_code || 'documents'} › ${(doc.category || 'circulars').toLowerCase()}`
                const snippetText = doc.snippet || doc.content?.slice(0, 200) || doc.title || 'Document uploaded to campus repository.'
                const fileType = doc.file_type || (doc.file_path ? doc.file_path.split('.').pop()?.toUpperCase() : 'PDF')
                const isForm = (doc.content_type === 'google_form') || fileType === 'GOOGLE_FORM' || fileType === 'FORM'
                const isDrive = (doc.content_type === 'drive_link') || fileType === 'DRIVE_LINK'
                const isWebLink = (doc.content_type === 'web_link') || fileType === 'WEB_LINK' || fileType === 'LINK'
                const isImage = (doc.content_type === 'image') || fileType === 'IMAGE' || fileType === 'PNG' || fileType === 'JPG' || fileType === 'JPEG'
                const isText = (doc.content_type === 'text') || fileType === 'TEXT'
                const isExcel = (doc.content_type === 'xlsx') || fileType === 'XLSX' || fileType === 'XLS'
                const isDocx = (doc.content_type === 'docx') || fileType === 'DOCX' || fileType === 'DOC'

                const badgeClass = isForm ? 'doc-tag doc-tag-form' : isDrive ? 'doc-tag doc-tag-drive' : isWebLink ? 'doc-tag doc-tag-link' : isImage ? 'doc-tag doc-tag-image' : isText ? 'doc-tag doc-tag-text' : isExcel ? 'doc-tag doc-tag-xlsx' : isDocx ? 'doc-tag doc-tag-docx' : 'doc-tag doc-tag-pdf'
                const badgeLabel = isForm ? '📝 GOOGLE FORM' : isDrive ? '📁 GOOGLE DRIVE' : isWebLink ? '🌐 WEB LINK' : isImage ? '🖼️ IMAGE (OCR)' : isText ? '💬 TEXT NOTICE' : isExcel ? '📊 EXCEL' : isDocx ? '📝 DOCX' : `📄 ${fileType}`
                const fileSize = doc.file_size || (isForm ? 'Online Form' : isWebLink ? 'Web Link' : isText ? 'Text Notice' : 'Document')
                const dept = doc.department || doc.college_code || 'General'

                return (
                  <article key={doc.id} className="result-card fade-in">
                    <div className="result-breadcrumb">
                      <div className="campus-favicon">{isForm ? '📝' : isDrive ? '📁' : isWebLink ? '🌐' : '🏛️'}</div>
                      <div>
                        <div className="result-site-title">{siteTitle}</div>
                        <div className="result-url">{displayUrl}</div>
                      </div>
                    </div>

                    <h2
                      className="result-title"
                      onClick={() => setSelectedDoc(doc)}
                    >
                      {doc.title}
                    </h2>

                    <p className="result-snippet">
                      {renderHighlightedSnippet(snippetText, query)}
                    </p>

                    <div className="result-meta-row">
                      <span className={badgeClass}>{badgeLabel}</span>
                      <span className={`audience-pill ${isTargetedDoc(doc) ? 'targeted' : 'campus'}`}>
                        {formatAudienceLabel(doc)}
                      </span>
                      <span>{fileSize}</span>
                      <span>• {doc.updated_date || 'Recent'}</span>
                      <span>• Dept: {dept}</span>
                      {doc.score !== undefined && (
                        <span className="ir-score">
                          • Relevance: {Math.round(doc.score * 100)}% match
                        </span>
                      )}
                    </div>

                    {/* Interactive Direct Action Buttons for All Attached Links & Forms */}
                    {(() => {
                      const allText = `${doc.content || ''} ${doc.snippet || ''} ${doc.url || ''}`
                      const matched = allText.match(/(?:https?:\/\/[^\s<>"'\)]+|www\.[^\s<>"'\)]+)/g) || []
                      const cleanedUrls = Array.from(new Set(matched.map(u => u.replace(/[.,;!*]+$/, ''))))
                      if (cleanedUrls.length === 0 && doc.url) {
                        cleanedUrls.push(doc.url)
                      }
                      if (cleanedUrls.length === 0) return null

                      return (
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
                          {cleanedUrls.map((u, i) => {
                            const isGoogleForm = u.includes('forms.gle') || u.includes('forms.google.com') || u.includes('docs.google.com/forms')
                            const isGoogleDrive = u.includes('drive.google.com')
                            let domain = ''
                            try {
                              domain = new URL(u.startsWith('http') ? u : `https://${u}`).hostname.replace('www.', '')
                            } catch {
                              domain = 'Link'
                            }

                            const btnText = isGoogleForm
                              ? (cleanedUrls.length > 1 ? `📝 Open Form (${domain}) ↗` : '📝 Open Registration Form ↗')
                              : isGoogleDrive
                              ? '📁 Open Google Drive ↗'
                              : (cleanedUrls.length > 1 ? `🌐 Open ${domain} ↗` : '🌐 Open Attached Link ↗')

                            return (
                              <a
                                key={i}
                                href={u.startsWith('http') ? u : `https://${u}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`result-link-btn ${isGoogleForm ? 'result-link-btn-form' : ''}`}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {btnText}
                              </a>
                            )
                          })}
                        </div>
                      )
                    })()}

                    {doc.sub_links && doc.sub_links.length > 0 && (
                      <div className="sublinks-grid">
                        {doc.sub_links.map((sub, i) => (
                          <div
                            key={i}
                            className="sublink-row"
                            onClick={() => setSelectedDoc({ ...doc, title: sub.title, snippet: sub.desc })}
                          >
                            <div>
                              <div className="sublink-title">{sub.title}</div>
                              <div className="sublink-desc">{sub.desc}</div>
                            </div>
                            <span className="sublink-chevron">›</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                )
              })
            )}
          </main>
        </div>
      )}

      {/* ==================== FLOATING PUBLISH BUTTON (FACULTY ONLY) ==================== */}
      {currentUser && currentUser.role === 'faculty' && (
        <button
          type="button"
          className="floating-publish-btn fade-in"
          onClick={() => setShowPublishModal(true)}
          title="Publish College Circular / Document"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          Publish Circular
        </button>
      )}

      {/* ==================== PUBLISH MULTIMODAL NOTICE MODAL (FACULTY ONLY) ==================== */}
      {showPublishModal && (
        <div className="modal-overlay" onClick={closePublishModal}>
          <div className="modal-content fade-in" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '540px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>📢</span>
                <h3 style={{ margin: 0, fontSize: '18px', color: '#202124' }}>
                  Publish College Notice ({currentUser?.college_code})
                </h3>
              </div>
              <button type="button" className="clear-btn" onClick={closePublishModal}>✕</button>
            </div>

            <form onSubmit={handlePublishDocument}>
              <div className="modal-body">
                {publishStatus && (
                  <div className="auth-alert-success" style={{ marginBottom: '16px' }}>
                    {publishStatus}
                  </div>
                )}

                {/* Multimodal Tab Switcher */}
                <div className="publish-tabs">
                  <button
                    type="button"
                    className={`publish-tab-btn ${publishType === 'file' ? 'active' : ''}`}
                    onClick={() => setPublishType('file')}
                  >
                    📎 Upload Document / Image
                  </button>
                  <button
                    type="button"
                    className={`publish-tab-btn ${publishType === 'text' ? 'active' : ''}`}
                    onClick={() => setPublishType('text')}
                  >
                    💬 WhatsApp / Text Notice
                  </button>
                </div>

                <div className="auth-field">
                  <label>Notice Title</label>
                  <input
                    type="text"
                    placeholder={publishType === 'file' ? 'e.g. B.Tech III Year Mid-1 Exam Timetable' : 'e.g. Holiday Notice - Gandhi Jayanti'}
                    value={publishTitle}
                    onChange={(e) => setPublishTitle(e.target.value)}
                    required
                  />
                </div>

                <div className="auth-field">
                  <label>Category</label>
                  <select
                    value={publishCategory}
                    onChange={(e) => setPublishCategory(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px',
                      border: '1px solid #dadce0',
                      borderRadius: '4px',
                      fontSize: '14px',
                      background: '#fff'
                    }}
                  >
                    <option value="OFFICIAL CIRCULARS">Official Circulars</option>
                    <option value="ACADEMICS">Academics</option>
                    <option value="TIMETABLES">Timetables</option>
                    <option value="TRAINING & PLACEMENTS">Training & Placements</option>
                    <option value="EVENTS & OPPORTUNITIES">Events & Opportunities</option>
                  </select>
                </div>

                {publishType === 'file' ? (
                  <div className="auth-field">
                    <label>Upload Document (PDF / Image / Word / Excel)</label>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xlsx,.xls"
                      onChange={handleFileChange}
                      required={!publishFile}
                      style={{ padding: '8px 0' }}
                    />
                    {imagePreviewUrl && (
                      <div className="upload-preview-card">
                        <img src={imagePreviewUrl} alt="Notice Preview" className="upload-preview-thumb" />
                        <div style={{ fontSize: '13px', color: '#3c4043' }}>
                          <strong>{publishFile?.name}</strong>
                          <div style={{ color: '#5f6368', fontSize: '11px' }}>
                            {publishFile ? `${roundFileSize(publishFile.size)} • OCR will extract text automatically` : ''}
                          </div>
                        </div>
                      </div>
                    )}
                    {!imagePreviewUrl && publishFile && (
                      <div className="upload-preview-card">
                        <span style={{ fontSize: '24px' }}>📄</span>
                        <div style={{ fontSize: '13px', color: '#3c4043' }}>
                          <strong>{publishFile.name}</strong>
                          <div style={{ color: '#5f6368', fontSize: '11px' }}>
                            {roundFileSize(publishFile.size)} • Ready to index
                          </div>
                        </div>
                      </div>
                    )}
                    <small style={{ color: '#70757a', fontSize: '11px', display: 'block', marginTop: '4px' }}>
                      Supports PDFs and images. OCR automatically converts circular photos into searchable text.
                    </small>
                  </div>
                ) : (
                  <div className="auth-field">
                    <label>Notice / WhatsApp Announcement Text</label>
                    <textarea
                      placeholder={`Paste official WhatsApp notice or circular text here...\n\nExample:\nDear Students & Faculty, Tomorrow will be a holiday for all departments on account of...`}
                      rows={5}
                      value={publishRawText}
                      onChange={(e) => setPublishRawText(e.target.value)}
                      required={publishType === 'text'}
                      style={{
                        width: '100%',
                        padding: '10px',
                        border: '1px solid #dadce0',
                        borderRadius: '4px',
                        fontFamily: 'inherit',
                        fontSize: '14px',
                        boxSizing: 'border-box',
                        lineHeight: 1.5
                      }}
                    />
                    <small style={{ color: '#16a34a', fontSize: '11px', display: 'block', marginTop: '4px' }}>
                      ✓ Pure text notice will be indexed instantly into the search engine with zero file size.
                    </small>
                  </div>
                )}

                {/* Zero-Friction Target Audience Selector */}
                <div className="auth-field" style={{ background: '#f8fafd', padding: '12px', borderRadius: '6px', border: '1px solid #d2e3fc' }}>
                  <label style={{ color: '#1a73e8', fontWeight: 600, marginBottom: '8px' }}>
                    Target Audience
                  </label>
                  <div className="audience-mode-pills">
                    <button
                      type="button"
                      className={`audience-mode-btn ${publishAudienceMode === 'auto' ? 'active' : ''}`}
                      onClick={() => setPublishAudienceMode('auto')}
                    >
                      ✨ Auto-Detect (Zero Friction)
                    </button>
                    <button
                      type="button"
                      className={`audience-mode-btn ${publishAudienceMode === 'all' ? 'active' : ''}`}
                      onClick={() => setPublishAudienceMode('all')}
                    >
                      🌐 Campus-Wide (All)
                    </button>
                    <button
                      type="button"
                      className={`audience-mode-btn ${publishAudienceMode === 'custom' ? 'active' : ''}`}
                      onClick={() => setPublishAudienceMode('custom')}
                    >
                      🎯 Specific Group
                    </button>
                  </div>

                  {publishAudienceMode === 'auto' && (
                    <small style={{ color: '#5f6368', fontSize: '11px', display: 'block', marginTop: '6px' }}>
                      Engine automatically reads Year, Branch & Section from your circular text/title.
                    </small>
                  )}

                  {publishAudienceMode === 'all' && (
                    <small style={{ color: '#137333', fontSize: '11px', display: 'block', marginTop: '6px' }}>
                      Notice will appear in every student's My Stream and trigger campus-wide push alerts.
                    </small>
                  )}

                  {publishAudienceMode === 'custom' && (
                    <div className="student-stream-grid" style={{ marginTop: '10px' }}>
                      <div>
                        <small style={{ color: '#5f6368', fontSize: '11px', display: 'block', marginBottom: '4px' }}>Branch</small>
                        <select
                          className="auth-select"
                          value={publishTargetBranch}
                          onChange={(e) => setPublishTargetBranch(e.target.value)}
                        >
                          <option value="ALL">All Branches</option>
                          {BRANCH_OPTIONS.map((b) => (
                            <option key={b} value={b}>{b}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <small style={{ color: '#5f6368', fontSize: '11px', display: 'block', marginBottom: '4px' }}>Year</small>
                        <select
                          className="auth-select"
                          value={publishTargetYear}
                          onChange={(e) => setPublishTargetYear(e.target.value)}
                        >
                          <option value="ALL">All Years</option>
                          {YEAR_OPTIONS.map((y) => (
                            <option key={y.value} value={y.value}>{y.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <small style={{ color: '#5f6368', fontSize: '11px', display: 'block', marginBottom: '4px' }}>Section</small>
                        <select
                          className="auth-select"
                          value={publishTargetSection}
                          onChange={(e) => setPublishTargetSection(e.target.value)}
                        >
                          {SECTION_OPTIONS.map((sec) => (
                            <option key={sec} value={sec}>{sec === 'ALL' ? 'All Sections' : `Sec ${sec}`}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                <div className="auth-field">
                  <label>Description / Additional Notes (Optional)</label>
                  <textarea
                    placeholder="Optional notes or details for students..."
                    rows={2}
                    value={publishDesc}
                    onChange={(e) => setPublishDesc(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px',
                      border: '1px solid #dadce0',
                      borderRadius: '4px',
                      fontFamily: 'inherit',
                      fontSize: '14px',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="google-btn"
                  onClick={closePublishModal}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="google-btn"
                  style={{ backgroundColor: '#1a73e8', color: '#ffffff', borderColor: '#1a73e8' }}
                  disabled={publishUploading}
                >
                  {publishUploading ? 'Publishing & Indexing...' : 'Publish to College'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== ADD SHORTCUT MODAL (CHROME STYLE) ==================== */}
      {showAddShortcutModal && (
        <div className="modal-overlay" onClick={closeAddShortcutModal}>
          <div className="chrome-shortcut-dialog fade-in" onClick={(e) => e.stopPropagation()}>
            <div className="chrome-dialog-title">Add shortcut</div>
            <form onSubmit={handleAddCustomShortcut}>
              <div className="chrome-field">
                <label>Name</label>
                <input
                  type="text"
                  className="chrome-input"
                  required
                  placeholder="e.g. Mid Timetable or Results Portal"
                  value={newShortcutName}
                  onChange={(e) => setNewShortcutName(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="chrome-field">
                <label>URL</label>
                <input
                  type="text"
                  className="chrome-input"
                  required
                  placeholder="https://... or search keyword"
                  value={newShortcutUrl}
                  onChange={(e) => setNewShortcutUrl(e.target.value)}
                />
              </div>

              <div className="chrome-dialog-actions">
                <button
                  type="button"
                  className="chrome-btn-cancel"
                  onClick={closeAddShortcutModal}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="chrome-btn-done"
                  disabled={!newShortcutName.trim() || !newShortcutUrl.trim()}
                >
                  Done
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== DOCUMENT DETAIL MODAL ==================== */}
      {selectedDoc && (() => {
        const selFileType = selectedDoc.file_type || (selectedDoc.file_path ? selectedDoc.file_path.split('.').pop()?.toUpperCase() : 'PDF')
        const selIsForm = (selectedDoc.content_type === 'google_form') || selFileType === 'GOOGLE_FORM' || selFileType === 'FORM'
        const selIsDrive = (selectedDoc.content_type === 'drive_link') || selFileType === 'DRIVE_LINK'
        const selIsWebLink = (selectedDoc.content_type === 'web_link') || selFileType === 'WEB_LINK' || selFileType === 'LINK'
        const selIsImage = (selectedDoc.content_type === 'image') || selFileType === 'IMAGE' || selFileType === 'PNG' || selFileType === 'JPG' || selFileType === 'JPEG'
        const selIsText = (selectedDoc.content_type === 'text') || selFileType === 'TEXT'
        const selIsExcel = (selectedDoc.content_type === 'xlsx') || selFileType === 'XLSX' || selFileType === 'XLS'
        const selIsDocx = (selectedDoc.content_type === 'docx') || selFileType === 'DOCX' || selFileType === 'DOC'

        const selBadgeClass = selIsForm ? 'doc-tag doc-tag-form' : selIsDrive ? 'doc-tag doc-tag-drive' : selIsWebLink ? 'doc-tag doc-tag-link' : selIsImage ? 'doc-tag doc-tag-image' : selIsText ? 'doc-tag doc-tag-text' : selIsExcel ? 'doc-tag doc-tag-xlsx' : selIsDocx ? 'doc-tag doc-tag-docx' : 'doc-tag doc-tag-pdf'
        const selBadgeLabel = selIsForm ? '📝 GOOGLE FORM' : selIsDrive ? '📁 GOOGLE DRIVE' : selIsWebLink ? '🌐 WEB LINK' : selIsImage ? '🖼️ IMAGE (OCR)' : selIsText ? '💬 TEXT NOTICE' : selIsExcel ? '📊 EXCEL' : selIsDocx ? '📝 DOCX' : `📄 ${selFileType}`

        return (
          <div className="modal-overlay" onClick={closeSelectedDoc}>
            <div className="modal-content fade-in" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span className={selBadgeClass} style={{ marginRight: '8px' }}>
                    {selBadgeLabel}
                  </span>
                  <span className={`audience-pill ${isTargetedDoc(selectedDoc) ? 'targeted' : 'campus'}`} style={{ marginRight: '8px' }}>
                    {formatAudienceLabel(selectedDoc)}
                  </span>
                  <span style={{ fontSize: '13px', color: '#70757a' }}>
                    {selectedDoc.category || 'Circular'} • {selectedDoc.department || selectedDoc.college_code || 'Campus'}
                  </span>
                </div>
                <button type="button" className="clear-btn" onClick={closeSelectedDoc}>✕</button>
              </div>

              <div className="modal-body">
                <h2 style={{ fontSize: '20px', color: '#202124', marginBottom: '12px' }}>
                  {selectedDoc.title}
                </h2>

                {/* Attached URL action cards */}
                {(() => {
                  const allModalText = `${selectedDoc.content || ''} ${selectedDoc.snippet || ''} ${selectedDoc.url || ''}`
                  const modalMatches = allModalText.match(/(?:https?:\/\/[^\s<>"'\)]+|www\.[^\s<>"'\)]+)/g) || []
                  const cleanedModalUrls = Array.from(new Set(modalMatches.map(u => u.replace(/[.,;!*]+$/, ''))))
                  if (cleanedModalUrls.length === 0 && selectedDoc.url) {
                    cleanedModalUrls.push(selectedDoc.url)
                  }
                  if (cleanedModalUrls.length === 0) return null

                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                      {cleanedModalUrls.map((u, i) => {
                        const isModalForm = u.includes('forms.gle') || u.includes('forms.google.com') || u.includes('docs.google.com/forms')
                        const isModalDrive = u.includes('drive.google.com')
                        let domain = ''
                        try {
                          domain = new URL(u.startsWith('http') ? u : `https://${u}`).hostname.replace('www.', '')
                        } catch {
                          domain = 'Link'
                        }

                        const label = isModalForm
                          ? `📝 Google Form (${domain})`
                          : isModalDrive
                          ? `📁 Google Drive Folder`
                          : `🌐 Official Portal (${domain})`

                        return (
                          <div key={i} className="link-action-card">
                            <div>
                              <strong style={{ fontSize: '13px', color: '#1e293b' }}>{label}:</strong>
                              <div className="link-url-text">{u}</div>
                            </div>
                            <a
                              href={u.startsWith('http') ? u : `https://${u}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`result-link-btn ${isModalForm ? 'result-link-btn-form' : ''}`}
                            >
                              {isModalForm ? 'Open Form ↗' : 'Visit Link ↗'}
                            </a>
                          </div>
                        )
                      })}
                    </div>
                  )
                })()}

                {/* If image notice, display image preview */}
                {selIsImage && selectedDoc.file_path && (
                  <div style={{ textAlign: 'center', marginBottom: '16px' }}>
                    <img
                      src={`${API_BASE}/documents/${selectedDoc.id}/file`}
                      alt={selectedDoc.title}
                      className="modal-doc-image"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none'
                      }}
                    />
                  </div>
                )}

                {/* If pure text / WhatsApp notice, show styled notice card */}
                {selIsText && (
                  <div className="whatsapp-notice-card">
                    <div className="whatsapp-notice-badge">
                      <span>💬</span> Official WhatsApp / Campus Announcement
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap', fontSize: '14px', lineHeight: 1.6, color: '#14532d' }}>
                      {selectedDoc.content || selectedDoc.snippet}
                    </div>
                  </div>
                )}

                <div style={{ padding: '12px', background: '#f8f9fa', borderRadius: '6px', marginBottom: '16px', fontSize: '14px', border: '1px solid #ebebeb' }}>
                  <strong>Matched Passage (IR Snippet):</strong>
                  <p style={{ marginTop: '6px', color: '#4d5156' }}>
                    "{renderHighlightedSnippet(selectedDoc.snippet || selectedDoc.title, query)}"
                  </p>
                </div>

                <h4 style={{ fontSize: '14px', marginBottom: '8px', color: '#5f6368' }}>
                  {selIsImage ? 'OCR Extracted Text (Searchable Index Data):' : selIsText ? 'Notice Content:' : 'Document Full Content (Extracted Text):'}
                </h4>
                <pre style={{
                  whiteSpace: 'pre-wrap',
                  fontFamily: 'monospace',
                  fontSize: '13px',
                  background: '#f1f3f4',
                  padding: '16px',
                  borderRadius: '6px',
                  lineHeight: 1.6,
                  maxHeight: '350px',
                  overflowY: 'auto'
                }}>
                  {selectedDoc.content || selectedDoc.snippet || 'Document indexed successfully. Original file stored safely in college repository.'}
                </pre>
              </div>

              <div className="modal-footer">
                <button type="button" className="google-btn" onClick={closeSelectedDoc}>
                  Close Preview
                </button>
                {selectedDoc.file_path && (
                  <button
                    type="button"
                    className="google-btn"
                    style={{ backgroundColor: '#1a73e8', color: '#ffffff', borderColor: '#1a73e8' }}
                    onClick={() => {
                      window.open(`${API_BASE}/documents/${selectedDoc.id}/file`, '_blank')
                    }}
                  >
                    {selIsImage ? '🖼️ View Full Image' : '📄 Open Document File'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}

export default App