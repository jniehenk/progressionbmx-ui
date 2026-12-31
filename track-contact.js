const trackContactDialog = document.createElement('dialog');
trackContactDialog.className = 'track-contact-dialog';
trackContactDialog.setAttribute('aria-labelledby', 'track-contact-title');
trackContactDialog.innerHTML = '<h2 id="track-contact-title">Add your track</h2>' +
  '<label for="track-contact-address">Email Progression BMX</label>' +
  '<input id="track-contact-address" type="text" value="info@progressionbmx.com" readonly />' +
  '<form method="dialog">' +
  '<button type="button" data-copy-email>Copy email address</button> ' +
  '<button type="submit">Close</button>' +
  '</form><div role="status"></div>';
document.body.append(trackContactDialog);

const trackContactAddress = trackContactDialog.querySelector('input');
const trackContactStatus = trackContactDialog.querySelector('[role="status"]');

trackContactDialog.querySelector('[data-copy-email]').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(trackContactAddress.value);
    trackContactStatus.textContent = 'Email address copied.';
  } catch {
    trackContactAddress.focus();
    trackContactAddress.select();
    trackContactStatus.textContent = 'Copy the selected email address.';
  }
});

for (const button of document.querySelectorAll('[data-track-contact]')) {
  button.addEventListener('click', () => {
    trackContactStatus.textContent = '';
    trackContactDialog.showModal();
  });
  button.hidden = false;
}
