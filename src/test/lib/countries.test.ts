import { describe, expect, it } from 'vitest'
import { COUNTRY_CODES, countryFlag, getCountries, searchCountries } from '../../lib/countries'

describe('countries', () => {
  const countries = getCountries('en')

  it('lists every code once, named and sorted', () => {
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length)
    expect(countries.find((c) => c.code === 'GB')?.name).toBe('United Kingdom')
    const names = countries.map((c) => c.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
  })

  it('builds flag emoji from the code', () => {
    expect(countryFlag('gb')).toBe('🇬🇧')
  })

  it('searches by name, word prefix, accents and code', () => {
    expect(searchCountries(countries, 'ital')[0].code).toBe('IT')
    expect(searchCountries(countries, 'kingdom').map((c) => c.code)).toContain('GB')
    expect(searchCountries(countries, 'cote').map((c) => c.code)).toContain('CI')
    expect(searchCountries(countries, 'de')[0].code).toBe('DE')
    expect(searchCountries(countries, '  ')).toHaveLength(countries.length)
    expect(searchCountries(countries, 'zzzz')).toEqual([])
  })
})
