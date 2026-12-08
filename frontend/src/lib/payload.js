// Builds a sample payload object from a JSON-schema subset ({ type: "object",
// properties: { key: { type } }, required: [...] }) so forms start pre-filled.
export function sampleFromSchema(schema) {
  const obj = {};
  for (const [key, def] of Object.entries(schema?.properties ?? {})) {
    if (def.type === 'number') obj[key] = 0;
    else if (def.type === 'boolean') obj[key] = false;
    else obj[key] = '';
  }
  return obj;
}
