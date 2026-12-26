# Fontes oficiais dos tribunais — captura de 26/12/2026

Este diretório preserva os documentos oficiais recapturados para a revisão técnica das súmulas e orientações jurisprudenciais. O arquivo `manifest.json` registra a origem, o formato, o tamanho e o SHA-256 de cada original.

- STF: CSV original exportado com 799 registros (736 súmulas comuns e 63 vinculantes).
- STJ: PDFs oficiais de inteiro teor e de verbetes cancelados.
- TST: livro oficial em RTF. O TXT é um derivado para extração, não uma fonte oficial independente.

O RTF foi armazenado em ZIP sem perda. O PDF de inteiro teor do STJ foi armazenado em ZIP dividido em quatro partes para respeitar o limite de envio do conector, sem alterar o documento. Ambos são recuperados byte por byte. Os demais documentos estão no formato original (ou, no caso do TXT, no formato do derivado).

Para restaurar todos os arquivos, validando cada parte e o SHA-256 de cada original, execute a partir deste diretório:

```sh
python restore.py restaurados
```

Os documentos não integram os recursos publicados da PWA. A preservação das fontes e a revisão técnica não equivalem à homologação jurídica independente, que permanece pendente.
