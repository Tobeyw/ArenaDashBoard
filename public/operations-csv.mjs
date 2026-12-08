function csvCell(value, type) {
  const text = String(value ?? '');
  const isAmount = type === 'usdt-balance' && /^-?\d+(?:\.\d+)?$/.test(text);
  const safeText = isAmount ? text : text.replace(/^[=+@-]/, "'$&");
  return '"' + safeText.replaceAll('"', '""') + '"';
}

export function operationsCsv(columns, items, format) {
  return '\uFEFF' + [
    columns.map(column => csvCell(column.label)).join(','),
    ...items.map(row => columns.map(({key, type}) => {
      const value = type === 'usdt-balance' ? row[key] ?? '—' : format(row[key], type);
      return csvCell(value, type);
    }).join(','))
  ].join('\r\n');
}
