// Neutral starter values. Your tokens.json (blank on install) is laid over these,
// so every value you add there wins. Nothing brand-specific lives here.
module.exports = {
  color: {
    primary: '#1F6FEB', onPrimary: '#FFFFFF', background: '#FFFFFF', surface: '#F6F7F9',
    border: '#D9DDE3', text: '#16181D', textMuted: '#5C6470', success: '#1A7F37', danger: '#CF222E',
  },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 48 },
  radius: { sm: 4, md: 8, lg: 12, pill: 999 },
  font: { family: 'Inter' },
  type: {
    h1: { size: 40, weight: 'Bold', lineHeight: 1.2 },
    h2: { size: 28, weight: 'Bold', lineHeight: 1.25 },
    h3: { size: 20, weight: 'Semi Bold', lineHeight: 1.3 },
    body: { size: 16, weight: 'Regular', lineHeight: 1.5 },
    label: { size: 14, weight: 'Medium', lineHeight: 1.3 },
    caption: { size: 12, weight: 'Regular', lineHeight: 1.4 },
  },
};
