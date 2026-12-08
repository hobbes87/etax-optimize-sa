const filingCodes = new Set(['4020', '4034', '4022', '4023']);
window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== 'http://localhost:3000' || location.origin !== event.origin) return;
  const data = event.data;
  if (data?.type !== 'ETAX_OPTIMIZE_AUTOFILL' || data.reviewed !== true || data.assessmentYear !== 2026) return;
  const entries = Object.entries(data.payload ?? {});
  if (!entries.length || entries.some(([code, value]) => !filingCodes.has(code) || typeof value !== 'string' || !/^\d+\.\d{2}$/.test(value))) return;
  chrome.storage.local.set({ pendingTaxPayload: { year: data.assessmentYear, fields: Object.fromEntries(entries), expires: Date.now() + 300000 } });
});

if (window.location.origin === 'https://secure.sarsefiling.co.za') {
  const btn = document.createElement('button');
  btn.textContent = '⚡ Auto-Fill Verified Tax Figures';
  Object.assign(btn.style, {
    position: 'fixed',
    bottom: '20px',
    right: '20px',
    zIndex: '999999',
    backgroundColor: '#002F5F',
    color: '#FFFFFF',
    border: '2px solid #C59B27',
    borderRadius: '6px',
    padding: '10px 16px',
    fontWeight: 'bold',
    cursor: 'pointer',
    boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
  });

  btn.addEventListener('click', () => {
    chrome.storage.local.get(['pendingTaxPayload'], ({ pendingTaxPayload }) => {
      if (!pendingTaxPayload?.fields || pendingTaxPayload.expires < Date.now()) {
        alert('No unlocked tax payload found. Trigger Auto-Fill from your eTaxOptimize SA dashboard first.');
        return;
      }

      if (!window.confirm('Confirm your open ITR12 is for assessment year ' + pendingTaxPayload.year + '. Review every populated amount before submitting.')) return;
      chrome.storage.local.remove('pendingTaxPayload');
      let filledCount = 0;
      const allLabels = Array.from(document.querySelectorAll('label, td, span, div'));

      Object.entries(pendingTaxPayload.fields).forEach(([sarsCode, amountValue]) => {
        const anchor = allLabels.find(
          (el) => el.children.length === 0 && el.textContent && el.textContent.trim() === sarsCode
        );
        if (anchor && anchor.parentElement) {
          const container = anchor.closest('tr') || anchor.parentElement.parentElement || anchor.parentElement;
          const targetInput = container ? container.querySelector('input[type="text"], input[type="number"]') : null;
          if (targetInput && !targetInput.disabled && !targetInput.readOnly) {
            targetInput.focus();
            targetInput.value = String(amountValue);
            targetInput.dispatchEvent(new Event('input', { bubbles: true }));
            targetInput.dispatchEvent(new Event('change', { bubbles: true }));
            targetInput.style.backgroundColor = '#ECFDF5';
            filledCount++;
          }
        }
      });

      alert(`eTaxOptimize SA populated ${filledCount} SARS source-code field(s). Please review before clicking Save & Calculate.`);
    });
  });

  document.body.appendChild(btn);
}
