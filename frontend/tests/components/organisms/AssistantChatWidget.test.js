import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite;
let AssistantChatWidget;

before(async () => {
  vite = await createServer({
    server: { middlewareMode: true, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'silent',
  });
  ({ default: AssistantChatWidget } = await vite.ssrLoadModule('/src/components/organisms/AssistantChatWidget.jsx'));
});

after(async () => {
  await vite?.close();
});

test('AssistantChatWidget merender tombol mengambang di pojok kanan bawah saat tertutup dan dialog saat initialOpen=true', () => {
  const closedHtml = renderToStaticMarkup(
    React.createElement(AssistantChatWidget, {
      title: 'Asisten Pelanggan',
      buttonLabel: 'Tanya Asisten',
      suggestions: ['Menu apa yang tersedia hari ini?'],
    })
  );

  assert.ok(closedHtml.includes('fixed bottom-5 right-4 sm:right-6 z-40'));
  assert.ok(closedHtml.includes('Tanya Asisten'));
  assert.equal(closedHtml.includes('role="dialog"'), false);

  const openHtml = renderToStaticMarkup(
    React.createElement(AssistantChatWidget, {
      title: 'Asisten Pelanggan',
      subtitle: 'Tanya menu dan harga.',
      buttonLabel: 'Tanya Asisten',
      initialOpen: true,
      suggestions: ['Menu apa yang tersedia hari ini?'],
    })
  );

  assert.ok(openHtml.includes('role="dialog"'));
  assert.ok(openHtml.includes('Asisten Pelanggan'));
  assert.ok(openHtml.includes('Menu apa yang tersedia hari ini?'));
  assert.equal(openHtml.includes('focus:outline-none'), false);
  assert.equal(openHtml.includes('#8C7E73'), false);
  assert.equal(openHtml.includes('—'), false);

  const svgs = openHtml.match(/<svg[^>]*>/g) || [];
  assert.ok(svgs.length > 0);
  for (const svg of svgs) {
    assert.ok(svg.includes('aria-hidden="true"'));
  }
});
