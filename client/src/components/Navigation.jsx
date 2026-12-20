import React, { useState, useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronDown, CircleUserRound, Code2, LogOut, Menu, Settings, UserRound, X } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

export default function Navigation({ user, onLogout }) {
  const [isOpen, setIsOpen] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const profileMenuRef = useRef(null)
  const location = useLocation()

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 50)
    }
    window.addEventListener('scroll', handleScroll)
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    if (!profileMenuOpen) return undefined

    const handlePointerDown = (event) => {
      if (!profileMenuRef.current?.contains(event.target)) {
        setProfileMenuOpen(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setProfileMenuOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [profileMenuOpen])

  const handleLogout = () => {
    setProfileMenuOpen(false)
    onLogout()
    setIsOpen(false)
  }

  const navItems = [
    { label: 'Dashboard', href: '/dashboard' },
    { label: 'Features', href: '/#features' },
    { label: 'Resume', href: '/resume' },
    { label: 'Mock Interview', href: '/interview' },
    { label: 'Coding Lab', href: '/coding' },
    { label: 'Assessment', href: '/assessment' },
  ]

  const isActiveNavItem = (href) => {
    if (href === '/resume') {
      return location.pathname.startsWith('/resume')
    }
    if (href === '/#features') {
      return location.pathname === '/' && location.hash === '#features'
    }
    return location.pathname === href
  }

  const navLinkClass = (item) =>
    `text-sm font-medium transition ${
      isActiveNavItem(item.href)
        ? 'text-cyan-400 font-semibold'
        : 'text-slate-300 hover:text-cyan-400'
    }`

  const handleNavClick = () => {
    setIsOpen(false)
  }

  const profileItems = [
    { label: 'My Profile', href: '/profile', icon: UserRound },
    { label: 'Account Settings', href: '/settings', icon: Settings },
    { label: 'My Submissions', href: '/submissions', icon: Code2 },
  ]
  const initials = String(user?.name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('')
  const avatarUrl = user?.profilePictureUrl || user?.avatarUrl || user?.picture

  return (
    <>
      <motion.nav
        initial={{ y: -100 }}
        animate={{ y: 0 }}
        className={`fixed top-0 z-50 w-full transition-all duration-300 ${
          scrolled
            ? 'border-b border-white/10 bg-slate-950/80 backdrop-blur-xl'
            : 'bg-transparent'
        }`}
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-20 items-center justify-between">
            {/* Logo */}
            <Link
              to="/"
              className="group flex items-center gap-2 text-2xl font-bold"
            >
              <div className="rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 p-2">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-white">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z" fill="currentColor"/>
                  <path d="M12 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 10c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4z" fill="white"/>
                </svg>
              </div>
              <span className="bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">
                AI Interview
              </span>
            </Link>

            {/* Desktop Menu */}
            <div className="hidden items-center gap-8 xl:flex">
              {navItems.map((item) => (
                <motion.div
                  key={item.href}
                  whileHover={{ y: -2 }}
                >
                  <Link to={item.href} className={navLinkClass(item)}>
                    {item.label}
                  </Link>
                </motion.div>
              ))}
            </div>

            {/* Right side buttons */}
            <div className="flex items-center gap-4">
              {user ? (
                <div ref={profileMenuRef} className="relative">
                  <motion.button
                    type="button"
                    aria-label="Open profile menu"
                    aria-haspopup="menu"
                    aria-expanded={profileMenuOpen}
                    onClick={() => setProfileMenuOpen((open) => !open)}
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.98 }}
                    className="flex max-w-[190px] items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1.5 pl-1.5 pr-2.5 text-left text-slate-100 transition hover:border-cyan-400/40 hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
                  >
                    <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 text-xs font-bold text-white ring-2 ring-white/10">
                      {initials || <CircleUserRound className="h-5 w-5" />}
                      {avatarUrl && <img src={avatarUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />}
                    </span>
                    <span className="hidden truncate text-sm font-semibold sm:block">{user.name || 'Account'}</span>
                    <ChevronDown className={`hidden h-4 w-4 shrink-0 text-slate-400 transition sm:block ${profileMenuOpen ? 'rotate-180' : ''}`} />
                  </motion.button>

                  <AnimatePresence>
                    {profileMenuOpen && (
                      <motion.div
                        role="menu"
                        aria-label="Profile menu"
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.98 }}
                        transition={{ duration: 0.16 }}
                        className="absolute right-0 top-full z-[60] mt-3 w-72 origin-top-right overflow-hidden rounded-2xl border border-white/10 bg-slate-900 p-2 shadow-2xl shadow-black/40"
                      >
                        <div className="flex items-center gap-3 border-b border-white/10 px-3 py-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 text-sm font-bold text-white">
                            {initials || <CircleUserRound className="h-5 w-5" />}
                            {avatarUrl && <img src={avatarUrl} alt="" className="h-full w-full object-cover" />}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-white">{user.name || 'Account'}</span>
                            <span className="block truncate text-xs text-slate-400">{user.email}</span>
                          </span>
                        </div>
                        <div className="py-2">
                          {profileItems.map(({ label, href, icon: Icon }) => (
                            <Link
                              key={href}
                              role="menuitem"
                              to={href}
                              onClick={() => setProfileMenuOpen(false)}
                              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-300 transition hover:bg-white/5 hover:text-cyan-300 focus:bg-white/5 focus:outline-none"
                            >
                              <Icon className="h-4 w-4 text-slate-400" />
                              {label}
                            </Link>
                          ))}
                        </div>
                        <div className="border-t border-white/10 pt-2">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={handleLogout}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-rose-300 transition hover:bg-rose-500/10 focus:bg-rose-500/10 focus:outline-none"
                          >
                            <LogOut className="h-4 w-4" />
                            Logout
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="hidden text-sm font-medium text-slate-300 transition hover:text-cyan-400 sm:inline"
                  >
                    Sign In
                  </Link>
                  <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
                    <Link
                      to="/register"
                      className="rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-cyan-500/30 transition hover:shadow-cyan-500/50"
                    >
                      Get Started
                    </Link>
                  </motion.div>
                </>
              )}

              {/* Mobile menu button */}
              <motion.button
                onClick={() => setIsOpen(!isOpen)}
                className="p-2 text-slate-400 hover:text-white xl:hidden"
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.95 }}
              >
                {isOpen ? <X size={24} /> : <Menu size={24} />}
              </motion.button>
            </div>
          </div>
        </div>
      </motion.nav>

      {/* Mobile Menu */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed inset-0 top-20 z-40 bg-slate-950 xl:hidden"
          >
            <div className="space-y-2 px-4 py-6">
              {navItems.map((item) => (
                <motion.div
                  key={item.href}
                  whileHover={{ x: 4 }}
                >
                  <Link
                    to={item.href}
                    onClick={handleNavClick}
                    className={`block rounded-lg px-4 py-3 text-sm font-medium transition ${
                      isActiveNavItem(item.href)
                        ? 'bg-slate-900 text-cyan-400 font-semibold'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-cyan-400'
                    }`}
                  >
                    {item.label}
                  </Link>
                </motion.div>
              ))}
              {!user && (
                <div className="border-t border-slate-800 pt-4 mt-4">
                    <Link
                      to="/login"
                      onClick={() => setIsOpen(false)}
                      className="block rounded-lg px-4 py-2 text-sm font-medium text-slate-300 transition hover:bg-slate-800"
                    >
                      Sign In
                    </Link>
                    <Link
                      to="/register"
                      onClick={() => setIsOpen(false)}
                      className="block rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-sm font-semibold text-white text-center mt-2"
                    >
                      Get Started
                    </Link>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
