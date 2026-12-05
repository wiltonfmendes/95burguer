// ============================================
// 95 BURGER — utilitários compartilhados
// ============================================

/**
 * Converte um link comum do Google Drive (o link de "Compartilhar")
 * em um link de imagem que pode ser usado direto numa tag <img>.
 * Aceita também links do Imgur, do Google Fotos publicado e URLs
 * "normais" de imagem (já retorna como está).
 */
export function resolverLinkImagem(url) {
  if (!url) return "";
  url = url.trim();

  // Padrão: https://drive.google.com/file/d/ID_DO_ARQUIVO/view?usp=sharing
  const padraoDrive1 = url.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (padraoDrive1) {
    return `https://lh3.googleusercontent.com/d/${padraoDrive1[1]}`;
  }

  // Padrão: https://drive.google.com/open?id=ID_DO_ARQUIVO
  const padraoDrive2 = url.match(/drive\.google\.com\/open\?id=([^&]+)/);
  if (padraoDrive2) {
    return `https://lh3.googleusercontent.com/d/${padraoDrive2[1]}`;
  }

  // Padrão: já é o link direto uc?id=
  const padraoDrive3 = url.match(
    /drive\.google\.com\/uc\?(?:export=view&)?id=([^&]+)/,
  );
  if (padraoDrive3) {
    return `https://lh3.googleusercontent.com/d/${padraoDrive3[1]}`;
  }

  // Qualquer outra URL (Imgur, CDN próprio, etc.) — usa como veio.
  return url;
}

/** Formata número como moeda brasileira. */
export function formatarMoeda(valor) {
  return (Number(valor) || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

/** Remove acentos e baixa a caixa — usado na busca. */
export function normalizarTexto(texto) {
  return (texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
