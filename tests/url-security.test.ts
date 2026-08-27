import { describe, expect, it } from "vitest";
import { validateStoreUrl } from "@/lib/security/url";

describe("validateStoreUrl — entradas válidas", () => {
  it("aceita uma URL completa e normaliza o domínio", () => {
    const r = validateStoreUrl("https://www.mercadolivre.com.br/");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.domain).toBe("mercadolivre.com.br");
  });

  it("aceita domínio digitado sem esquema", () => {
    const r = validateStoreUrl("shopee.com.br");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.domain).toBe("shopee.com.br");
  });

  it("ignora caixa alta e ponto final do host", () => {
    const r = validateStoreUrl("HTTPS://WWW.Amazon.COM.BR./s?k=bolsa");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.domain).toBe("amazon.com.br");
  });
});

describe("validateStoreUrl — bloqueios de rede", () => {
  const blocked: Array<[string, string]> = [
    ["http://localhost:3000", "loopback"],
    ["http://localhost", "loopback"],
    ["http://127.0.0.1", "loopback"],
    ["https://127.1", "loopback"],
    ["http://10.0.0.5", "private_network"],
    ["http://192.168.1.1", "private_network"],
    ["http://172.16.4.9", "private_network"],
    ["http://169.254.169.254", "private_network"],
    ["http://100.100.100.200", "private_network"],
    ["http://0.0.0.0", "private_network"],
    ["http://[::1]", "ip_literal"],
    ["http://[fd00::1]", "ip_literal"],
    ["http://200.150.100.50", "ip_literal"],
    ["http://2130706433", "loopback"],
    ["http://0x7f000001", "loopback"],
    ["http://minha-loja.local", "reserved_tld"],
    ["http://servidor.internal", "reserved_tld"],
    ["http://roteador", "loopback"],
  ];

  it.each(blocked)("rejeita %s", (url, reason) => {
    const r = validateStoreUrl(url);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(reason);
  });
});

describe("validateStoreUrl — protocolo, credenciais e porta", () => {
  it("rejeita file://", () => {
    const r = validateStoreUrl("file:///etc/passwd");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("protocol");
  });

  it("rejeita gopher:// e outros esquemas", () => {
    const r = validateStoreUrl("gopher://evil.example.org");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("protocol");
  });

  it("rejeita usuário e senha embutidos", () => {
    const r = validateStoreUrl("https://admin:senha@mercadolivre.com.br");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("credentials");
  });

  it("rejeita porta não padrão", () => {
    const r = validateStoreUrl("https://mercadolivre.com.br:8080");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("port");
  });

  it("rejeita quebra de linha usada em request splitting", () => {
    const r = validateStoreUrl("https://mercadolivre.com.br\r\nHost: interno");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("control_chars");
  });

  it("rejeita entrada vazia", () => {
    const r = validateStoreUrl("   ");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("empty");
  });

  it("rejeita texto que não é URL", () => {
    const r = validateStoreUrl("://///");
    expect(r.ok).toBe(false);
  });
});
