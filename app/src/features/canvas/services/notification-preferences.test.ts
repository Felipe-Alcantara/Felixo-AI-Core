import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  readNotificationPreferences,
  saveNotificationPreferences,
  toggleMuted,
  withVolume,
} from './notification-preferences'

function storage(initial?: string) {
  let value = initial ?? null
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next
    },
  }
}

describe('notification preferences', () => {
  it('keeps sound on by default and persists the muted choice as volume 0', () => {
    const target = storage()
    expect(readNotificationPreferences(target)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES)

    saveNotificationPreferences({ ...DEFAULT_NOTIFICATION_PREFERENCES, volume: 0, lastVolume: 0.6 }, target)
    expect(readNotificationPreferences(target)).toMatchObject({ volume: 0, lastVolume: 0.6 })
  })

  it('migrates the old format: muted becomes volume 0 and remembers the old volume', () => {
    expect(readNotificationPreferences(storage('{"soundEnabled":false,"volume":0.7}'))).toMatchObject({
      volume: 0,
      lastVolume: 0.7,
    })
    expect(readNotificationPreferences(storage('{"soundEnabled":false,"volume":0}'))).toMatchObject({
      volume: 0,
      lastVolume: 1,
    })
    expect(readNotificationPreferences(storage('{"soundEnabled":true,"volume":0.3}'))).toMatchObject({
      volume: 0.3,
      lastVolume: 0.3,
    })
    expect(readNotificationPreferences(storage('{"soundEnabled":true,"volume":0}'))).toMatchObject({
      volume: 0,
      lastVolume: 1,
    })
  })

  it('unmuting returns to the last non-zero volume', () => {
    let sound = withVolume({ volume: 1, lastVolume: 1 }, 0.4)
    sound = toggleMuted(sound)
    expect(sound.volume).toBe(0)
    sound = toggleMuted(sound)
    expect(sound.volume).toBe(0.4)
    // Arrastar o controle até 0 também muta, sem perder o volume anterior.
    sound = withVolume(sound, 0)
    expect(sound).toEqual({ volume: 0, lastVolume: 0.4 })
    expect(toggleMuted(sound).volume).toBe(0.4)
  })

  it('fails safely when stored preferences are invalid', () => {
    expect(readNotificationPreferences(storage('{not-json'))).toEqual(
      DEFAULT_NOTIFICATION_PREFERENCES,
    )
    expect(readNotificationPreferences(storage('{"soundEnabled":"no"}')).volume).toBe(1)
  })

  it('persists and clamps the volume', () => {
    const target = storage()
    saveNotificationPreferences({ ...DEFAULT_NOTIFICATION_PREFERENCES, volume: 0.4 }, target)
    expect(readNotificationPreferences(target).volume).toBe(0.4)

    saveNotificationPreferences({ ...DEFAULT_NOTIFICATION_PREFERENCES, volume: 5 }, target)
    expect(readNotificationPreferences(target).volume).toBe(1)

    saveNotificationPreferences({ ...DEFAULT_NOTIFICATION_PREFERENCES, volume: -2 }, target)
    expect(readNotificationPreferences(target).volume).toBe(0)
  })

  it('keeps the system notification off by default and reads the saved choice', () => {
    expect(DEFAULT_NOTIFICATION_PREFERENCES.system).toEqual({
      enabled: false,
      categories: { 'needs-response': true, failed: true, finished: false },
      finishedMinSeconds: 60,
    })

    const target = storage()
    saveNotificationPreferences(
      {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        system: {
          enabled: true,
          categories: { 'needs-response': false, failed: true, finished: true },
          finishedMinSeconds: 0,
        },
      },
      target,
    )
    expect(readNotificationPreferences(target).system).toEqual({
      enabled: true,
      categories: { 'needs-response': false, failed: true, finished: true },
      finishedMinSeconds: 0,
    })
  })

  it('ignores a malformed system block and keeps the defaults', () => {
    const stored = '{"system":{"enabled":"yes","categories":{"failed":"no","finished":true},"finishedMinSeconds":-5}}'
    expect(readNotificationPreferences(storage(stored)).system).toEqual({
      enabled: false,
      categories: { 'needs-response': true, failed: true, finished: true },
      finishedMinSeconds: 60,
    })
  })
})
