import { formatSelectedSpecs, parseSelectedSpecs } from './selectedSpecs';

describe('selectedSpecs', () => {
  it('formats server bundle snapshots without exposing JSON or product IDs', () => {
    const label = (contents: string) => formatSelectedSpecs(JSON.stringify({ _purchaseMode: 'bundle', _bundleItems: contents }));
    expect(label('[{"name":"A","quantity":2,"productId":42},{"name":"B"}]')).toBe('Bundle deal / A x2, B x1');
    expect(label('[{"name":')).toBe('Bundle deal');
    expect(label('[{"name":{}},null]')).toBe('Bundle deal');
    expect(label('A+B')).toBe('Bundle deal / A+B');
  });

  it('trims primitive values and drops empty or object specs', () => {
    expect(parseSelectedSpecs(JSON.stringify({
      Size: ' Small ',
      Color: '',
      Meta: { nested: true },
      Count: 2,
    }))).toEqual({
      Size: 'Small',
      Count: '2',
    });
  });

  it('does not render object values as object Object', () => {
    const label = formatSelectedSpecs(JSON.stringify({
      Size: 'S',
      Bad: { nested: true },
    }));

    expect(label).toBe('Size: S');
    expect(label).not.toContain('[object Object]');
  });

  it('renders bundle metadata without reparsing unsafe display values', () => {
    const label = formatSelectedSpecs(JSON.stringify({
      Size: 'S',
      _purchaseMode: 'bundle',
      _bundleItems: 'Bowl x2',
    }));

    expect(label).toBe('Size: S / Bundle deal / Bowl x2');
  });

  it('parses legacy human-readable selectedSpecs without console noise', () => {
    expect(parseSelectedSpecs('Size: Large Delivery: Express')).toEqual({
      Size: 'Large',
      Delivery: 'Express',
    });
    expect(parseSelectedSpecs('Color=Red Size=S')).toEqual({
      Color: 'Red',
      Size: 'S',
    });
    expect(formatSelectedSpecs('Size: Large Delivery: Express')).toBe('Size: Large / Delivery: Express');
  });
});
