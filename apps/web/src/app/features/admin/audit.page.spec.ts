import { buildDiff } from './audit.page';

describe('buildDiff', () => {
  it('marca solo los campos que cambiaron', () => {
    const rows = buildDiff({ name: 'Aceite', minStock: '10.000', version: 1 }, { name: 'Aceite 1 L', minStock: '10.000', version: 2 });
    expect(rows.filter((r) => r.changed).map((r) => r.key)).toEqual(['name', 'version']);
  });

  it('un alta no marca cambios: todo es nuevo', () => {
    const rows = buildDiff(null, { sku: 'X-1' });
    expect(rows).toEqual([{ key: 'sku', before: '', after: 'X-1', changed: false }]);
  });
});
