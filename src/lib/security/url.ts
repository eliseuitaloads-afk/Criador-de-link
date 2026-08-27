/**
 * Validacao da URL de loja informada pelo usuario.
 *
 * Premissa de seguranca principal: o backend NUNCA faz uma requisicao HTTP
 * para a URL digitada. Essa URL serve apenas para identificar de qual loja o
 * usuario esta falando. Cada adaptador conhece o seu proprio endpoint, que e
 * uma constante do codigo. Isso remove a classe inteira de SSRF por
 * "fetch no que o usuario mandou".
 *
 * As checagens abaixo sao a segunda camada: mesmo servindo so para
 * identificacao, uma entrada como `http://127.0.0.1:8080` ou
 * `file:///etc/passwd` e rejeitada antes de chegar ao registro de adaptadores.
 */

export type UrlRejectionReason =
  | "empty"
  | "malformed"
  | "protocol"
  | "credentials"
  | "ip_literal"
  | "loopback"
  | "private_network"
  | "reserved_tld"
  | "port"
  | "control_chars";

export type UrlValidation =
  | { ok: true; domain: string; hostname: string; href: string }
  | { ok: false; reason: UrlRejectionReason; message: string };

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const ALLOWED_PORTS = new Set(["", "80", "443"]);

/** TLDs e nomes que so existem dentro de uma rede. */
const RESERVED_SUFFIXES = [
  ".local",
  ".localhost",
  ".internal",
  ".intranet",
  ".home.arpa",
  ".test",
  ".invalid",
  ".example",
];

const LOOPBACK_NAMES = new Set(["localhost", "ip6-localhost", "ip6-loopback"]);

const MESSAGES: Record<UrlRejectionReason, string> = {
  empty: "Informe o endereço da loja.",
  malformed: "Esse endereço não parece uma URL válida.",
  protocol: "Use um endereço que comece com http:// ou https://.",
  credentials: "Remova usuário e senha do endereço.",
  ip_literal: "Informe o endereço do site da loja, não um número de IP.",
  loopback: "Endereços locais não podem ser pesquisados.",
  private_network: "Endereços de rede privada não podem ser pesquisados.",
  reserved_tld: "Esse endereço não aponta para um site público.",
  port: "Use o endereço padrão da loja, sem porta personalizada.",
  control_chars: "Esse endereço contém caracteres inválidos.",
};

function reject(reason: UrlRejectionReason): UrlValidation {
  return { ok: false, reason, message: MESSAGES[reason] };
}

/** IPv4 decimal pontuado, incluindo formas curtas como `10.1`. */
function isIpv4Like(host: string): boolean {
  if (!/^[0-9.]+$/.test(host)) return false;
  const parts = host.split(".");
  return parts.length >= 2 && parts.length <= 4 && parts.every((p) => p !== "");
}

/** Formas exoticas que resolvem para IP: `0x7f000001`, `2130706433`, `0177.1`. */
function isNumericHost(host: string): boolean {
  return (
    /^\d+$/.test(host) ||
    /^0x[0-9a-f]+$/i.test(host) ||
    /^0[0-7]+$/.test(host) ||
    /^(0x[0-9a-f]+|0[0-7]*|\d+)(\.(0x[0-9a-f]+|0[0-7]*|\d+))+$/i.test(host)
  );
}

function isIpv6Literal(hostname: string): boolean {
  return hostname.startsWith("[") && hostname.endsWith("]");
}

function ipv4Octets(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

function isPrivateIpv4(host: string): boolean {
  const o = ipv4Octets(host);
  if (!o) return true; // forma nao canonica: trate como suspeita
  const [a, b] = o;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true; // link-local / metadata cloud
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast e reservado
  return false;
}

/**
 * Valida a URL da loja e devolve o dominio normalizado
 * (minusculo, sem ponto final, sem `www.`).
 */
export function validateStoreUrl(input: string): UrlValidation {
  const raw = (input ?? "").trim();
  if (!raw) return reject("empty");

  // Caracteres de controle, incluindo CR/LF usados em request splitting.
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) return reject("control_chars");

  // Aceita "mercadolivre.com.br" digitado sem esquema.
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return reject("malformed");
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) return reject("protocol");
  if (url.username || url.password) return reject("credentials");

  // O host e avaliado antes da porta: para `localhost:3000`, "endereco local"
  // e uma resposta mais util do que "porta invalida".
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname) return reject("malformed");

  if (isIpv6Literal(hostname)) return reject("ip_literal");
  if (LOOPBACK_NAMES.has(hostname)) return reject("loopback");

  if (isNumericHost(hostname) || isIpv4Like(hostname)) {
    if (/^127\./.test(hostname)) return reject("loopback");
    if (isPrivateIpv4(hostname)) return reject("private_network");
    return reject("ip_literal");
  }

  if (RESERVED_SUFFIXES.some((s) => hostname.endsWith(s))) {
    return reject("reserved_tld");
  }

  // Um host sem ponto nao e um dominio publico (ex.: "intranet", "router").
  if (!hostname.includes(".")) return reject("loopback");

  if (!ALLOWED_PORTS.has(url.port)) return reject("port");

  const domain = hostname.replace(/^www\./, "");

  return { ok: true, domain, hostname, href: url.href };
}
