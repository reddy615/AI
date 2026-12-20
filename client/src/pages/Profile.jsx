import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useDispatch, useSelector } from 'react-redux'
import { ArrowUpRight, Check, Clock3, Code2, Mail, ShieldCheck, UserRound } from 'lucide-react'
import api from '../api/api'
import { useToast } from '../components/ToastProvider'
import { useLanguage } from '../context/LanguageContext'
import { setUser } from '../store/store'

const sectionContent = {
  profile: {
    eyebrow: 'Your account',
    title: 'My Profile',
    description: 'Manage your personal information and review your account details.',
  },
  settings: {
    eyebrow: 'Preferences',
    title: 'Account Settings',
    description: 'Customize the preferences available for your account.',
  },
  submissions: {
    eyebrow: 'Your progress',
    title: 'My Submissions',
    description: 'Review your coding submissions and completed assessments.',
  },
}

function getInitials(name) {
  return String(name || 'User')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('')
}

function formatDate(value) {
  if (!value) return 'Not available'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Not available'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function ProfileAvatar({ user, className = '' }) {
  const image = user?.profilePictureUrl || user?.avatarUrl || user?.picture
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 font-bold text-white ${className}`}>
      {getInitials(user?.name)}
      {image && <img src={image} alt="" className="absolute inset-0 h-full w-full object-cover" />}
    </span>
  )
}

export default function Profile({ section = 'profile' }) {
  const user = useSelector((state) => state.auth.user)
  const dispatch = useDispatch()
  const toast = useToast()
  const { language, languages, setLanguage } = useLanguage()
  const [nameDraft, setNameDraft] = useState(user?.name || '')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [settingsMessage, setSettingsMessage] = useState('')
  const [loadingSubmissions, setLoadingSubmissions] = useState(section === 'submissions')
  const [submissionsError, setSubmissionsError] = useState('')
  const [codingHistory, setCodingHistory] = useState([])
  const [assessmentAttempts, setAssessmentAttempts] = useState([])
  const page = sectionContent[section] || sectionContent.profile

  useEffect(() => {
    setNameDraft(user?.name || '')
  }, [user?.name])

  useEffect(() => {
    if (section !== 'submissions') return undefined

    let active = true
    const loadSubmissions = async () => {
      setLoadingSubmissions(true)
      setSubmissionsError('')
      try {
        const response = await api.get('/api/analytics/overview')
        const analytics = response.data.data?.analytics || response.data.analytics || {}
        if (!active) return
        setCodingHistory(Array.isArray(analytics.codingHistory) ? analytics.codingHistory : [])
        setAssessmentAttempts(Array.isArray(analytics.quizAttempts) ? analytics.quizAttempts : [])
      } catch (error) {
        if (!active) return
        const message = error.response?.data?.message || 'Unable to load your submissions. Please try again.'
        setSubmissionsError(message)
      } finally {
        if (active) setLoadingSubmissions(false)
      }
    }

    loadSubmissions()
    return () => {
      active = false
    }
  }, [section])

  const submissionItems = useMemo(() => [
    ...codingHistory.map((attempt) => ({ ...attempt, type: 'coding' })),
    ...assessmentAttempts.map((attempt) => ({ ...attempt, type: 'assessment' })),
  ].sort((left, right) => new Date(right.date || right.createdAt || 0) - new Date(left.date || left.createdAt || 0)), [codingHistory, assessmentAttempts])

  const saveProfile = async (event) => {
    event.preventDefault()
    const name = nameDraft.trim()
    if (!name) {
      toast.error('Name cannot be empty.')
      return
    }

    setSaving(true)
    try {
      const response = await api.patch('/api/profile', { name })
      const updatedUser = response.data.data?.user || response.data.user || response.data.data
      if (!updatedUser?.name) throw new Error('The updated profile was not returned by the server.')
      dispatch(setUser(updatedUser))
      setEditing(false)
      toast.success('Profile updated.')
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || 'Unable to update your profile.')
    } finally {
      setSaving(false)
    }
  }

  const changeLanguage = async (nextLanguage) => {
    setSettingsMessage('')
    const saved = await setLanguage(nextLanguage)
    if (saved === false) {
      setSettingsMessage('Language changed on this device, but could not be saved to your account.')
      return
    }
    setSettingsMessage('Your language preference has been updated.')
  }

  return (
    <div className="min-h-[calc(100vh-5rem)] bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-10 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-8">
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-cyan-300">{page.eyebrow}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{page.title}</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">{page.description}</p>
        </div>

        <nav aria-label="Profile sections" className="mb-6 flex flex-wrap gap-2">
          {[
            { label: 'My Profile', href: '/profile', current: section === 'profile' },
            { label: 'Account Settings', href: '/settings', current: section === 'settings' },
            { label: 'My Submissions', href: '/submissions', current: section === 'submissions' },
          ].map((item) => (
            <Link
              key={item.href}
              to={item.href}
              aria-current={item.current ? 'page' : undefined}
              className={`rounded-full border px-4 py-2 text-sm font-medium transition ${
                item.current
                  ? 'border-cyan-400/40 bg-cyan-400/10 text-cyan-200'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-white'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {section === 'profile' && (
          <div className="grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
            <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl shadow-black/10">
              <ProfileAvatar user={user} className="h-20 w-20 text-2xl ring-4 ring-white/5" />
              <h2 className="mt-5 text-2xl font-semibold">{user?.name || 'Account'}</h2>
              <p className="mt-1 break-all text-sm text-slate-400">{user?.email || 'Email unavailable'}</p>
              <span className="mt-5 inline-flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1.5 text-xs font-semibold capitalize text-cyan-200">
                <ShieldCheck className="h-4 w-4" />
                {user?.role || 'Member'}
              </span>
              <div className="mt-6 border-t border-white/10 pt-5 text-sm text-slate-400">
                <div className="flex items-center justify-between gap-4">
                  <span>Member since</span>
                  <span className="text-right text-slate-200">{formatDate(user?.createdAt)}</span>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold">Personal information</h2>
                  <p className="mt-1 text-sm text-slate-400">Update the profile details supported by your account.</p>
                </div>
                {!editing && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-cyan-400/40 hover:bg-cyan-400/5"
                  >
                    Edit profile
                  </button>
                )}
              </div>

              {editing ? (
                <form onSubmit={saveProfile} className="mt-6 space-y-5">
                  <label className="block text-sm font-medium text-slate-300">
                    Full name
                    <input
                      autoComplete="name"
                      maxLength={80}
                      required
                      value={nameDraft}
                      onChange={(event) => setNameDraft(event.target.value)}
                      className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3 text-white outline-none transition focus:border-cyan-400"
                    />
                  </label>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Check className="h-4 w-4" />
                      {saving ? 'Saving…' : 'Save changes'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNameDraft(user?.name || '')
                        setEditing(false)
                      }}
                      className="rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-white/5"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <dl className="mt-6 space-y-5">
                  <div>
                    <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500"><UserRound className="h-4 w-4" />Full name</dt>
                    <dd className="mt-1 text-sm text-slate-100">{user?.name || 'Not provided'}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500"><Mail className="h-4 w-4" />Email address</dt>
                    <dd className="mt-1 break-all text-sm text-slate-100">{user?.email || 'Not provided'}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500"><Clock3 className="h-4 w-4" />Account status</dt>
                    <dd className="mt-1 text-sm text-slate-100">{user?.isActive === false ? 'Inactive' : 'Active'}</dd>
                  </div>
                </dl>
              )}
            </section>
          </div>
        )}

        {section === 'settings' && (
          <div className="space-y-6">
            <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 sm:p-8">
              <h2 className="text-lg font-semibold">Language preference</h2>
              <p className="mt-1 text-sm text-slate-400">Choose the language used by the platform where translations are available.</p>
              <label className="mt-5 block max-w-sm text-sm font-medium text-slate-300">
                Display language
                <select
                  value={language}
                  onChange={(event) => changeLanguage(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-cyan-400"
                >
                  {languages.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              {settingsMessage && <p role="status" className="mt-3 text-sm text-cyan-200">{settingsMessage}</p>}
            </section>
            <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 sm:p-8">
              <h2 className="text-lg font-semibold">Password</h2>
              <p className="mt-1 text-sm text-slate-400">Password changes are not currently available through this platform’s account API.</p>
            </section>
          </div>
        )}

        {section === 'submissions' && (
          <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 sm:p-8">
            {submissionsError && (
              <div role="alert" className="mb-5 rounded-2xl border border-rose-400/20 bg-rose-400/5 p-4 text-sm text-rose-200">
                {submissionsError}
              </div>
            )}
            {loadingSubmissions ? (
              <div className="py-12 text-center text-sm text-slate-400">Loading your submission history…</div>
            ) : submissionItems.length ? (
              <div className="space-y-3">
                {submissionItems.map((item, index) => {
                  const date = item.date || item.createdAt
                  const isCoding = item.type === 'coding'
                  const itemId = item._id || item.id
                  return (
                    <article key={`${item.type}-${itemId || date || index}`} className="rounded-2xl border border-white/10 bg-slate-950/50 p-4 sm:flex sm:items-center sm:justify-between sm:gap-6">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 rounded-xl bg-white/5 p-2 text-cyan-300">
                          {isCoding ? <Code2 className="h-5 w-5" /> : <Check className="h-5 w-5" />}
                        </span>
                        <div className="min-w-0">
                          <h3 className="truncate font-semibold text-white">
                            {isCoding ? item.challenge || 'Coding challenge' : `${item.module || 'Assessment'} assessment`}
                          </h3>
                          <p className="mt-1 text-xs text-slate-400">{formatDate(date)}{isCoding && item.language ? ` · ${item.language}` : ''}</p>
                          {isCoding && item.status && <p className="mt-1 text-xs capitalize text-slate-500">{item.status.replace(/-/g, ' ')}</p>}
                          {!isCoding && <p className="mt-1 text-xs text-slate-500">Correct {item.correctCount || 0} · Incorrect {item.wrongCount || 0} · Skipped {item.skippedCount || 0}</p>}
                        </div>
                      </div>
                      <div className="mt-4 flex shrink-0 items-center justify-between gap-4 sm:mt-0">
                        <span className="rounded-full border border-white/10 px-3 py-1 text-sm font-semibold text-slate-200">Score {Number(item.score || 0)}%</span>
                        {!isCoding && itemId && (
                          <Link to={`/result/${itemId}`} className="inline-flex items-center gap-1 text-sm font-semibold text-cyan-300 transition hover:text-cyan-200">
                            Details <ArrowUpRight className="h-4 w-4" />
                          </Link>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="py-12 text-center">
                <Code2 className="mx-auto h-8 w-8 text-slate-600" />
                <p className="mt-3 font-semibold text-slate-200">No submissions yet</p>
                <p className="mt-1 text-sm text-slate-400">Completed coding runs and assessments will appear here.</p>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
