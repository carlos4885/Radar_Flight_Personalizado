// Foto de un avión con su crédito (Planespotters exige mostrar autor y enlace).

/**
 * url: imagen; credito: { autor, fuente, enlace } o null;
 * deOtro: matrícula del avión de la foto si no es este (foto «de la especie»).
 */
export function crearFoto(url, credito, { deOtro = null, nombreModelo = '', clase = 'foto' } = {}) {
  const fig = document.createElement('figure');
  fig.className = clase;
  const img = document.createElement('img');
  img.src = url; img.alt = deOtro ? `Foto de otro ${nombreModelo}` : 'Foto del avión'; img.loading = 'lazy';
  img.onerror = () => fig.remove();
  fig.appendChild(img);

  const pie = document.createElement('figcaption');
  if (deOtro) {
    const nota = document.createElement('div');
    nota.className = 'foto-otro';
    nota.textContent = `Foto de otro ${nombreModelo || 'avión del mismo modelo'} (${deOtro})`;
    pie.appendChild(nota);
  }
  if (credito && (credito.autor || credito.fuente)) {
    const texto = '📷 ' + [credito.autor, credito.fuente].filter(Boolean).join(' · ');
    const c = document.createElement(credito.enlace ? 'a' : 'span');
    c.className = 'foto-credito';
    c.textContent = texto;
    if (credito.enlace) { c.href = credito.enlace; c.target = '_blank'; c.rel = 'noopener noreferrer'; }
    c.addEventListener('click', e => e.stopPropagation());
    pie.appendChild(c);
  }
  if (pie.childNodes.length) fig.appendChild(pie);
  return fig;
}
