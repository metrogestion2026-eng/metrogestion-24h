const app = document.querySelector('#app-view');
const nav = document.querySelector('#module-nav');
const content = document.querySelector('#module-content');
const panel = document.querySelector('#mobility-panel');
const siteLink = document.querySelector('#mobility-link');

const tab = document.createElement('button');
tab.type = 'button';
tab.className = 'button secondary';
tab.textContent = '🚦 Movilidad';
tab.setAttribute('aria-controls', panel.id);
tab.setAttribute('aria-expanded', 'false');

function closeMobility() {
  if (panel.classList.contains('hidden')) return;
  panel.classList.add('hidden');
  panel.querySelector('iframe')?.remove();
  content.classList.remove('hidden');
  tab.classList.remove('active');
  tab.setAttribute('aria-expanded', 'false');
}

function positionTab() {
  const anchor = nav.querySelector('[data-module="t_programadas"]')
    || nav.querySelector('[data-module="hotel"]');
  if (app.classList.contains('hidden') || !anchor) {
    closeMobility();
    tab.remove();
    return;
  }
  if (anchor.nextElementSibling !== tab) anchor.after(tab);
}

tab.addEventListener('click', () => {
  if (!panel.classList.contains('hidden')) return;
  nav.querySelectorAll('button.active').forEach(button => button.classList.remove('active'));
  tab.classList.add('active');
  tab.setAttribute('aria-expanded', 'true');
  content.classList.add('hidden');
  panel.classList.remove('hidden');
  const frame = document.createElement('iframe');
  frame.title = 'Centro de movilidad de Metroges';
  frame.className = 'mobility-frame';
  frame.referrerPolicy = 'no-referrer';
  frame.src = siteLink.href;
  panel.append(frame);
});

// Close before the legacy modules intercept navigation during capture.
nav.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button && button !== tab) closeMobility();
}, true);

const observer = new MutationObserver(positionTab);
observer.observe(nav, {childList:true});
observer.observe(app, {attributes:true, attributeFilter:['class']});
positionTab();
