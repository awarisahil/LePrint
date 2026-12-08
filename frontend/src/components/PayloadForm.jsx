export default function PayloadForm({ schema, value, onChange }) {
  const properties = schema?.properties ?? {};
  const required = new Set(schema?.required ?? []);
  const entries = Object.entries(properties);

  if (!entries.length) {
    return <p className="text-sm text-gray-500">This template defines no fields — switch to JSON mode.</p>;
  }

  const setField = (key, v) => onChange({ ...value, [key]: v });

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {entries.map(([key, def]) => (
        <div key={key}>
          <label className="block text-sm font-medium capitalize">
            {key.replace(/_/g, ' ')}
            {required.has(key) && <span className="text-red-500"> *</span>}
          </label>
          {def.type === 'number' ? (
            <input
              type="number"
              value={value[key] ?? ''}
              onChange={(e) => setField(key, e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full p-2 border rounded"
            />
          ) : def.type === 'boolean' ? (
            <input
              type="checkbox"
              checked={Boolean(value[key])}
              onChange={(e) => setField(key, e.target.checked)}
              className="mt-3"
            />
          ) : (
            <input
              type="text"
              value={value[key] ?? ''}
              onChange={(e) => setField(key, e.target.value)}
              className="w-full p-2 border rounded"
            />
          )}
        </div>
      ))}
    </div>
  );
}
