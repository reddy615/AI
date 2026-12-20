import React from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowUpRight,
  BarChart3,
  BrainCircuit,
  Calculator,
  Code2,
  FileSearch,
  MessagesSquare,
} from 'lucide-react'

const features = [
  {
    title: 'AI-powered Mock Interviews',
    description: 'Practice realistic interviews with AI-generated questions, response feedback, and performance evaluation.',
    icon: BrainCircuit,
    href: '/interview',
    action: 'Start a mock interview',
  },
  {
    title: 'Technical, HR, and Behavioral Interviews',
    description: 'Choose technical, HR, or behavioral interview sessions and build confidence across interview formats.',
    icon: MessagesSquare,
    href: '/interview',
    action: 'Explore interview practice',
  },
  {
    title: 'Resume Analysis',
    description: 'Upload your resume for analysis, review your results, and manage your resume in one place.',
    icon: FileSearch,
    href: '/resume',
    action: 'Analyze your resume',
  },
  {
    title: 'Coding Assessments',
    description: 'Solve programming challenges in the coding lab and review evaluated submissions.',
    icon: Code2,
    href: '/coding',
    action: 'Open Coding Lab',
  },
  {
    title: 'Aptitude and Practice Tests',
    description: 'Prepare with aptitude, reasoning, verbal, and other assessment practice tests.',
    icon: Calculator,
    href: '/assessment',
    action: 'Browse assessments',
  },
  {
    title: 'Performance Analytics',
    description: 'Track assessment results, identify weak areas, and use personalized insights to guide your practice.',
    icon: BarChart3,
    href: '/analytics',
    action: 'View your analytics',
  },
]

export default function Features() {
  return (
    <div className="min-h-[calc(100vh-5rem)] bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-12 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <motion.header
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="mx-auto mb-12 max-w-3xl text-center"
        >
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-cyan-300">Practice with purpose</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Platform Features</h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-400 sm:text-base">
            Build interview confidence with focused practice, useful feedback, and progress insights.
          </p>
        </motion.header>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ title, description, icon: Icon, href, action }, index) => (
            <motion.article
              key={title}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: index * 0.06 }}
              className="group flex flex-col rounded-2xl border border-white/10 bg-gradient-to-br from-slate-900/90 to-slate-800/50 p-6 transition hover:-translate-y-1 hover:border-cyan-400/30 hover:shadow-xl hover:shadow-cyan-950/20 sm:p-7"
            >
              <span className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-600/20 text-cyan-300">
                <Icon className="h-6 w-6" />
              </span>
              <h2 className="text-lg font-semibold text-white">{title}</h2>
              <p className="mt-3 flex-1 text-sm leading-relaxed text-slate-400">{description}</p>
              <Link
                to={href}
                className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-cyan-300 transition hover:text-cyan-200"
              >
                {action}
                <ArrowUpRight className="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
            </motion.article>
          ))}
        </div>
      </div>
    </div>
  )
}
