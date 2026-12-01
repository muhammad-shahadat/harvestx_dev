// A search term is matched literally: % and _ in it are not wildcards.
export const containsPattern = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;
