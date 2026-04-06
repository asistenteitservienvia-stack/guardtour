/**
 * GuardTour - Generar QR Codes imprimibles
 * 
 * Uso: node src/utils/generate-qr.js
 * 
 * Genera un archivo HTML con todos los QR codes listos para imprimir.
 * Cada QR tiene el código del checkpoint que la app escaneará.
 * 
 * Requiere: npm install qrcode (ya incluido)
 */

require('dotenv').config();
const { query, pool } = require('../db');
const fs = require('fs');
const path = require('path');

// Mini QR generator - genera SVG sin dependencias externas
// En producción puedes usar la librería 'qrcode' para mejor calidad
function generateQRPlaceholder(data, size = 200) {
  // Este es un placeholder visual - en producción usar librería qrcode
  const encoded = encodeURIComponent(data);
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encoded}&margin=10`;
}

async function generateQRPage() {
  console.log('🏗️  Generando página de QR codes...');

  try {
    const checkpoints = await query(
      'SELECT id, code, name, zone, icon, sort_order FROM checkpoints WHERE active = true ORDER BY sort_order'
    );

    if (checkpoints.rows.length === 0) {
      console.log('❌ No hay checkpoints registrados');
      return;
    }

    const cards = checkpoints.rows.map(cp => {
      const qrData = JSON.stringify({ t: 'gt', c: cp.code, id: cp.id });
      const qrUrl = generateQRPlaceholder(qrData);
      const zoneColor = cp.zone === 'Perímetro' ? '#e67e22' : cp.zone === 'Interior' ? '#1a7fb5' : '#2d8a56';

      return `
      <div class="card">
        <div class="card-header" style="background: ${zoneColor}">
          <span class="icon">${cp.icon}</span>
          <span class="zone">${cp.zone}</span>
        </div>
        <div class="card-body">
          <img src="${qrUrl}" alt="QR ${cp.code}" class="qr-img" />
          <h3>${cp.name}</h3>
          <p class="code">${cp.code}</p>
          <p class="order">Punto #${cp.sort_order}</p>
        </div>
        <div class="card-footer">
          <small>GuardTour · Grupo SARP</small>
        </div>
      </div>`;
    }).join('\n');

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>GuardTour - Códigos QR de Checkpoints</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', Arial, sans-serif; background: #f5f5f5; padding: 20px; }
    h1 { text-align: center; margin-bottom: 8px; color: #1a1d26; font-size: 24px; }
    .subtitle { text-align: center; color: #666; margin-bottom: 30px; font-size: 14px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 20px; max-width: 960px; margin: 0 auto; }
    .card { background: white; border-radius: 12px; overflow: hidden; border: 1px solid #e0e0e0; break-inside: avoid; }
    .card-header { padding: 10px 14px; display: flex; align-items: center; justify-content: space-between; color: white; }
    .card-header .icon { font-size: 20px; }
    .card-header .zone { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }
    .card-body { padding: 16px; text-align: center; }
    .qr-img { width: 160px; height: 160px; margin: 0 auto 12px; display: block; border: 4px solid #f0f0f0; border-radius: 8px; }
    .card-body h3 { font-size: 15px; margin-bottom: 4px; color: #1a1d26; }
    .card-body .code { font-size: 18px; font-weight: 800; color: #1a7fb5; font-family: monospace; margin: 4px 0; }
    .card-body .order { font-size: 12px; color: #999; }
    .card-footer { padding: 8px 14px; background: #fafafa; border-top: 1px solid #f0f0f0; text-align: center; }
    .card-footer small { color: #aaa; font-size: 10px; }
    .instructions { max-width: 960px; margin: 0 auto 24px; background: white; border-radius: 12px; padding: 20px; border: 1px solid #e0e0e0; }
    .instructions h2 { font-size: 16px; margin-bottom: 10px; color: #1a1d26; }
    .instructions ol { padding-left: 20px; }
    .instructions li { margin-bottom: 6px; font-size: 13px; color: #555; line-height: 1.5; }
    @media print {
      body { padding: 0; background: white; }
      .instructions { display: none; }
      .grid { gap: 12px; }
      .card { border: 2px solid #ddd; page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <h1>🛡️ GuardTour - Códigos QR</h1>
  <p class="subtitle">Grupo SARP · ${checkpoints.rows.length} checkpoints · Generado: ${new Date().toLocaleDateString('es-VE')}</p>
  
  <div class="instructions">
    <h2>📋 Instrucciones</h2>
    <ol>
      <li>Imprime esta página en papel normal o adhesivo.</li>
      <li>Recorta cada tarjeta con su código QR.</li>
      <li>Plastifica las tarjetas para protegerlas de la intemperie.</li>
      <li>Pega cada QR en su punto de control correspondiente a una altura visible.</li>
      <li>El guardia escanea el QR con la app al pasar por cada punto.</li>
    </ol>
  </div>

  <div class="grid">
    ${cards}
  </div>
</body>
</html>`;

    const outputPath = path.resolve(__dirname, '../../qr-codes.html');
    fs.writeFileSync(outputPath, html, 'utf8');
    console.log(`✅ QR codes generados: ${outputPath}`);
    console.log(`   ${checkpoints.rows.length} checkpoints`);
    console.log('   Abre el archivo en un navegador e imprime (Ctrl+P)');
  } catch (err) {
    console.error('❌ Error:', err.message);
  } finally {
    await pool.end();
  }
}

generateQRPage();
