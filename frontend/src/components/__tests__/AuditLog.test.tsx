import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { AuditLog, type AuditLogLine } from '../AuditLog'

describe('AuditLog', () => {
  it('renders waiting state when lines are empty and not active', () => {
    render(<AuditLog lines={[]} active={false} />)
    expect(screen.getByText('waiting')).toBeInTheDocument()
    expect(screen.getByText(/click "Run audit" to sweep/i)).toBeInTheDocument()
  })

  it('renders scanning state when active is true', () => {
    render(<AuditLog lines={[]} active={true} />)
    expect(screen.getByText('scanning')).toBeInTheDocument()
  })

  it('renders completed state and lines when log lines exist and active is false', () => {
    const lines: AuditLogLine[] = [
      { nodeId: 'n1', nodeName: 'raw_table', psi: 4.51, status: 'flagged', done: true }
    ]
    render(<AuditLog lines={lines} active={false} />)
    expect(screen.getByText('completed')).toBeInTheDocument()
    expect(screen.getByText(/checking raw_table/i)).toBeInTheDocument()
    expect(screen.getByText(/flagged/i)).toBeInTheDocument()
  })
})
