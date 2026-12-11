import { describe, expect, it } from 'vitest';
import { CsvFormatError, parseEurosToCents, parseRevolutCsv } from '../src';
import { fixture } from './helpers';

describe('parseEurosToCents', () => {
  it('convertit les formats courants en centimes', () => {
    expect(parseEurosToCents('-16.50')).toBe(-1650);
    expect(parseEurosToCents('16,5')).toBe(1650);
    expect(parseEurosToCents('1 234.56')).toBe(123456);
    expect(parseEurosToCents('0.00')).toBe(0);
    expect(parseEurosToCents('0.01')).toBe(1);
  });

  it('refuse un montant illisible', () => {
    expect(() => parseEurosToCents('abc')).toThrow();
    expect(() => parseEurosToCents('1.234')).toThrow();
  });
});

describe('parseRevolutCsv', () => {
  it('lit les 51 lignes du relevé de novembre sans erreur', () => {
    const { rows, errors } = parseRevolutCsv(fixture);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(51);
  });

  it('calcule l’impact réel montant − frais (abonnement Premium)', () => {
    const premium = parseRevolutCsv(fixture).rows.find((r) => r.description === "Frais d'abonnement Premium")!;
    expect(premium.amount).toBe(0);
    expect(premium.fee).toBe(1099);
    expect(premium.netAmount).toBe(-1099);
  });

  it('accepte les fins de ligne Windows et le BOM', () => {
    const { rows } = parseRevolutCsv('﻿' + fixture.replace(/\n/g, '\r\n'));
    expect(rows).toHaveLength(51);
  });

  it('refuse un fichier qui n’est pas un relevé Revolut', () => {
    expect(() => parseRevolutCsv('Date,Libellé,Montant\n2026-11-01,Test,-1')).toThrow(CsvFormatError);
  });

  it('signale une ligne mal formée sans bloquer les autres', () => {
    const broken = fixture.replace('-16.50,0.00,EUR', 'seize,0.00,EUR');
    const { rows, errors } = parseRevolutCsv(broken);
    expect(rows).toHaveLength(50);
    expect(errors[0]?.line).toBe(2);
  });
});

describe('nom du marchand', () => {
  it('retire les préfixes de virement entrant et sortant', async () => {
    const { merchantFromDescription } = await import('../src');
    expect(merchantFromDescription('Virement de : JEAN MARTIN')).toBe('JEAN MARTIN');
    expect(merchantFromDescription('Virement à : JEAN MARTIN')).toBe('JEAN MARTIN');
  });
});
