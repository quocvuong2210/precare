const { getDefaultConfig } = require('expo/metro-config');
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const directory = path.join(__dirname, '.expo');
const output = path.join(directory, 'report-pdf-viewer.js');
const template = readFileSync(path.join(__dirname, 'src/assets/report-pdf-viewer.template.html'), 'utf8');
const viewer = template.replace(/<!-- (pdf(?:\.worker)?\.min\.mjs) -->/g, (_, script) => {
  const source = readFileSync(require.resolve(`pdfjs-dist/legacy/build/${script}`), 'utf8');
  return `<script type="module">${source.replace(/<\/script/gi, '<\\/script')}\n</script>`;
});

// Embed the renderer in the JS bundle so opening a report never fetches a viewer asset.
const moduleSource = `module.exports = ${JSON.stringify(viewer)};\n`;
if (!existsSync(output) || readFileSync(output, 'utf8') !== moduleSource) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(output, moduleSource);
}

module.exports = getDefaultConfig(__dirname);
