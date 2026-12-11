import { describe, expect, it } from 'vitest'
import { getKycOrigin, isKycMessage, isVeriffProgressMessage, isWithinFrame } from '../../lib/kycMessage'

// Minimal stand-in for a window tree: each window knows only its parent, and a top window is its own parent
const makeWindow = (parent?: Window): Window => {
  const win = {} as { parent: Window }
  win.parent = parent ?? (win as unknown as Window)
  return win as unknown as Window
}

describe('KYC messages', () => {
  it('uses the exact configured origin', () => {
    expect(getKycOrigin('https://demo.idflow.ch/verification?email=user@example.com')).toBe('https://demo.idflow.ch')
    expect(getKycOrigin('https://idflow.ch.attacker.example')).not.toBe('https://idflow.ch')
  })

  it('accepts only valid, expected KYC payloads', () => {
    expect(isKycMessage({ type: 'kyc-status', status: 'confirmed' })).toBe(true)
    expect(isKycMessage({ type: 'kyc-tokens', accessToken: 'access', refreshToken: 'refresh', userId: 'user', expiresIn: 3600 })).toBe(true)
    expect(isKycMessage({ type: 'kyc-status', status: 'attacker-controlled' })).toBe(false)
    expect(isKycMessage({ type: 'kyc-complete', accessToken: 'unexpected' })).toBe(false)
  })

  it('accepts the Veriff progress messages sent by idflow', () => {
    expect(isKycMessage({ type: 'kyc-veriff-ready' })).toBe(true)
    expect(isKycMessage({ type: 'kyc-veriff-error' })).toBe(true)
    expect(isKycMessage({ type: 'kyc-veriff-error', detail: 'unexpected' })).toBe(false)
    expect(isVeriffProgressMessage({ type: 'kyc-veriff-error' })).toBe(true)
    expect(isVeriffProgressMessage({ type: 'kyc-complete' })).toBe(false)
    expect(isVeriffProgressMessage({ type: 'kyc-status', status: 'confirmed' })).toBe(false)
  })
})

describe('isWithinFrame', () => {
  const wallet = makeWindow()
  const kycFrame = makeWindow(wallet)
  const veriffPage = makeWindow(kycFrame)
  const otherFrame = makeWindow(wallet)

  it('accepts the frame itself and windows nested inside it', () => {
    expect(isWithinFrame(kycFrame, kycFrame)).toBe(true)
    expect(isWithinFrame(veriffPage, kycFrame)).toBe(true)
  })

  it('rejects windows outside the frame', () => {
    expect(isWithinFrame(otherFrame, kycFrame)).toBe(false)
    expect(isWithinFrame(wallet, kycFrame)).toBe(false)
    expect(isWithinFrame(makeWindow(otherFrame), kycFrame)).toBe(false)
  })

  it('rejects a missing source or frame', () => {
    expect(isWithinFrame(null, kycFrame)).toBe(false)
    expect(isWithinFrame(veriffPage, null)).toBe(false)
    expect(isWithinFrame(veriffPage, undefined)).toBe(false)
  })

  it('stops after the maximum depth', () => {
    let deep = veriffPage
    for (let i = 0; i < 5; i++) deep = makeWindow(deep)
    expect(isWithinFrame(deep, kycFrame)).toBe(false)
  })
})
