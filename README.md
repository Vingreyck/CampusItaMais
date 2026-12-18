# Campus Ita+

Campus 3D da **UFS – Campus Prof. Alberto Carvalho (Itabaiana/SE)** mostrando os projetos da gestão, com um painel de gestão separado (estilo Jira simplificado).

## O que tem

### Site público (`/`)
Só a planta 3D e o filtro, como pedido:

- **Filtro de 3 bolinhas** (canto inferior esquerdo): 🔴 planejamento (a fazer) · 🟡 em andamento · 🟢 concluídos. Clicar numa bolinha mostra no campus só os projetos daquela cor e abre a lista deles.
- **Clique num projeto**: a câmera voa até o local, um feixe de luz marca o ponto e abre o painel com descrição, progresso, **checklist das subtarefas** (com datas), fotos e documentos públicos.
- Link direto por projeto: `/projeto/<id>` (botão “Compartilhar”).

### Painel de gestão (`/admin`) — aplicativo separado, sem login, no estilo do Jira
- **Quadro** com as colunas *A fazer → Em andamento → Em análise → Concluído* (não há coluna “Ideias”: o próprio Plano de Gestão já é a ideia). Os cartões se movem arrastando com o mouse ou pelo teclado (Espaço, setas, Espaço). Cada coluna aparece no site com a cor do seu grupo: A fazer em 🔴, Em andamento e Em análise em 🟡, Concluído em 🟢.
- **Cartões** com chave `ITA-n`, prioridade, progresso das subtarefas, anexos, prazo (vermelho se atrasado), responsável e se está no mapa. O menu “…” do cartão traz: abrir, copiar link do site, posicionar no mapa, mover para o topo/fim e excluir.
- **Criar**: diálogo completo (atalho `C`, opção “Criar outro”) ou criação rápida no pé de cada coluna.
- **Filtros rápidos**: busca (atalho `/`), responsável (avatares), categoria, “Sem local no mapa”, “Dependem de terceiros”, “Ocultos do site”.
- **Projeto** (abre em `/admin/tarefa/ITA-n`):
  - Título e descrição (a descrição aparece no site).
  - **Subtarefas**: checklist reordenável por arraste, com descrição, responsável, e-mail, prazo e data em que foi feita.
  - **Documentos**: PDF, fotos e planilhas, cada um público ou privado; uma foto pode ser a capa.
  - **Detalhes**: responsável, prioridade, **dependência** (sem dependência, outro setor do campus, Reitoria/UFS ou órgão externo, com o nome de quem em texto livre — aparece como etiqueta roxa no cartão, no relatório e no site público), categoria e relator.
  - **Datas**: início, previsão e conclusão (preenchidas sozinhas ao mover o cartão).
  - **Atividade** com abas **Comentários** (atalho `M`; `Ctrl+Enter` salva) e **Histórico** (cada alteração registrada).
- **E-mail com Enter**: em projetos e subtarefas, digite um e-mail e pressione Enter. A pessoa recebe a tarefa na hora.
- **Mapa do campus**: arraste a bolinha de um projeto da lista até o ponto do campus; no mapa, arraste as bolinhas para ajustar (vista “Planta” ou “3D”).
- **Relatório** por período (com atalhos) pronto para **imprimir/salvar em PDF**: projetos e etapas concluídos, em andamento, novos projetos e histórico de ações.
- **Pautas e relatórios** (menu “Pautas e relatórios”), tudo montado sozinho a partir do Painel e pronto para **imprimir/salvar em PDF**:
  - **Pauta de acompanhamento**: a tabela “Tópico / O que tratar / Encaminhamento” da reunião com a Direção. As ações mais urgentes (prioridade, prazo vencido, impedimentos, dependências, reuniões sem registro) são agrupadas pelos **temas do Painel** (Infraestrutura, Gestão Administrativa e de Pessoal etc.), com o próximo passo de cada uma, as reuniões realizadas, o que depende da Reitoria, os impedimentos e a agenda de reuniões agrupada por setor.
  - **Relatório mensal**: capa, apresentação, desenvolvimento, quadro de evolução mês a mês, avanços e tabela de reuniões. O texto já vem redigido com os números do mês; pode ser editado, salvo (por mês) ou redigido pela IA (Groq). A evolução usa uma fotografia diária das contagens.
  - **Pauta por setor** (ex.: DIACI): traz as ações com subtarefa “Reunião com a DIACI” e também as que tratam do assunto do setor (palavras editáveis), que entram na pauta com 1 clique e **Análise por prioridade** (ex.: em análise + altíssima).
- **App instalável**: o painel pode ser instalado como aplicativo (janela própria, sem barra do navegador, ícone na área de trabalho/celular) pelo botão “Instalar como app” do menu lateral ou pelo menu do Chrome/Edge. O manifesto e os ícones ficam dentro do painel e só são entregues com sessão; o site público não anuncia nada. A sessão se renova a cada uso (vale 30 dias sem abrir).
- **Meu dia** (perfil **Diretoria**): quem tem o perfil Diretoria (definido em Acessos) abre o painel direto nesta tela, que mostra só o que importa hoje:
  - **Agenda** cadastrada em segundos por texto ou voz: “14h DIACI”, “amanhã 9h Prof. João sobre o refeitório”, várias de uma vez (“amanhã 9h DIACI, 14h CTI e 16h Reitoria”). Reunião com um setor já nasce com a **pauta** (ações com subtarefa citando o setor).
  - **Registrar resultado**: ditar ou escrever a ata; conclui as subtarefas tratadas (ex.: “Reunião com a DIACI”) e guarda a ata como comentário nas ações. Pauta do setor, relatório mensal e histórico se atualizam sozinhos.
  - **Para decidir hoje**: até 5 ações urgentes que não estão em nenhuma reunião do dia, com motivo e próximo passo; a primeira é a “Prioridade do dia”.
  - **Gravar a reunião inteira**: o celular grava em trechos de 5 min, enviados e transcritos (Whisper/Groq) durante a reunião; o áudio é apagado assim que vira texto. Ao encerrar, a IA descarta a conversa sem importância e propõe ata (resumo, decisões, encaminhamentos), etapas a concluir, etapas novas, próximas reuniões na agenda e lembretes pessoais; nada muda antes de o diretor confirmar. Reunião longa (2 h é o normal) tem os pontos relevantes de cada trecho separados já durante a reunião, então o resumo sai em ~1 min depois de encerrar; nenhum pedido passa do limite gratuito por minuto da Groq e, se o limite diário estourar, o processamento espera e continua sozinho; gravação interrompida pode ser retomada ou resumida; também aceita arquivo de áudio ou vídeo de outro app (Gravador do celular, WhatsApp, Meet), de até 300 MB. Com o **ffmpeg** (já vem na imagem do Railway) todo áudio vira voz compacta (mono, 16 kHz, Opus ~11 MB/h), sem silêncios longos (onde o Whisper inventa texto) e com o volume igualado, e arquivos longos são transcritos em pedaços de 10 min encadeados. Os pontos de cada trecho usam o modelo menor da Groq (`GROQ_POINTS_MODEL`, padrão `openai/gpt-oss-20b`), que tem cota gratuita própria; a ata usa o principal. Em desenvolvimento o ffmpeg é opcional (`FFMPEG_PATH`); sem ele o limite volta a 24 MB por arquivo. Conta 1 uso diário da IA por reunião.
  - **A equipe mexeu** (últimas 24 h), **Pessoal** (lembretes privados: ninguém mais vê, nem a chave mestra) e **Fechar o dia** (reuniões sem registro + o que tem amanhã).
- **Mapeamento de impedimentos** (menu “Impedimentos”): registra os obstáculos que dificultam ou impedem a execução das ações do Plano de Gestão. Cada impedimento tem: **ação vinculada** (escolhida entre as ações já cadastradas, para não duplicar informação; ou o eixo em texto livre), descrição do problema, **categoria** (financeiro, estrutural, administrativo, operacional, outros), **impacto** (baixo, médio, alto), responsável, **providência necessária**, **prazo** e **situação** (em análise, em resolução, resolvido).
  - Painel de indicadores (total, por situação, impacto alto em aberto e prazo vencido; clicar filtra a lista), busca por nome ou descrição, filtros por impacto e categoria, edição e troca rápida de situação.
  - Identificação visual: faixa e etiqueta coloridas por situação, barras de impacto e selo “Atrasado”. Resolvidos vão para o fim da lista.
  - Cada mudança fica no **histórico** do impedimento. **Não há exclusão**: os registros ficam guardados como histórico institucional (se a ação vinculada for excluída, o impedimento permanece). Os impedimentos são internos e **nunca aparecem no site público**.
- **Acessos**: gera, regenera e revoga os links-chave das pessoas.
- **Importar com IA** (botão no quadro): cole ou dite um texto, envie um arquivo (PDF, Word, Excel, CSV, texto) ou grave a voz. A IA gratuita da **Groq** propõe ações novas e atualizações de ações que já existem (situação, prioridade, subtarefas). Você confere a **prévia**, desmarca o que não quiser e confirma.
  - O texto de PDF/Word/Excel é extraído no servidor, sem IA. **E-mails, telefones, CPF e CNPJ são trocados por marcadores antes de sair do servidor** e voltam depois. O áudio não é guardado.
  - A IA nunca apaga nem sobrescreve o que foi escrito no painel (descrição, categoria, responsável e prazo só entram se estiverem vazios) e não inventa datas.
  - Tem teto diário de usos (`AI_DAILY_LIMIT`). O modelo é escolhido sozinho na lista da Groq (ou fixado em `GROQ_MODEL`). Sem `GROQ_API_KEY`, o recurso fica desligado e o resto do sistema não muda.
- **Importar do Jira** (botão no quadro): recebe o CSV exportado do Jira (“Exportar CSV (todos os campos)”), mostra a prévia e importa projetos, subtarefas, responsáveis, prioridades, datas e comentários. Aceita cabeçalhos em português ou inglês. Reimportar o mesmo arquivo **atualiza** os itens (pela chave `KAN-n`) sem duplicar e sem apagar o que foi feito no painel, como a posição no mapa.

## Segurança do painel (sem login)

- Cada pessoa recebe um **link-chave pessoal**: `https://<site>/acesso#<chave>`. A chave vai no `#`, que o navegador nunca envia a servidores, logs ou ao `Referer`.
- Ao abrir o link, o navegador recebe um cookie de sessão **httpOnly / Secure / `__Host-`** assinado, válido por 30 dias e renovado a cada uso.
- **Sem sessão, o painel não existe**: `/admin`, os arquivos JS/CSS do painel e toda a API `/api/admin/*` respondem **exatamente** como uma URL inexistente. Não há botão, link ou tela de login no site.
- O site público é um **build separado**, sem nenhuma linha do código do painel (`web/dist/site` não contém nem a palavra “admin”).
- Alterações exigem o cabeçalho `X-CIM-Admin` (anti-CSRF). A troca de chave tem limite de tentativas, e as chaves são guardadas apenas como hash SHA-256.
- Gerar novo link ou revogar derruba **na hora** as sessões daquela pessoa. A chave mestra (`ADMIN_ACCESS_KEY`) só muda no servidor.
- Os e-mails enviados **nunca** contêm o endereço do painel.

## Arquitetura

```
web/            React + Vite + Tailwind
  src/site/     site público (build → web/dist/site)
  src/admin/    painel (build → web/dist/admin, servido só com sessão)
  src/shared/   campus 3D (Three.js / React Three Fiber), status, utilitários
server/         Node + Express 5 + Drizzle ORM
  drizzle/      migrações SQL (aplicadas automaticamente ao iniciar)
```

- Banco: **PostgreSQL** em produção; em desenvolvimento, **PGlite** (Postgres embutido, sem instalar nada).
- Uploads: pasta `DATA_DIR/uploads`, um volume persistente no Railway.
- E-mail: Resend ou Brevo (API HTTPS). Também aceita SMTP, mas **o Railway bloqueia SMTP fora do plano Pro**. Sem provedor configurado, os envios são simulados e registrados.

## Rodando localmente

```bash
npm install
cp .env.example .env   # preencha JWT_SECRET e ADMIN_ACCESS_KEY
npm run dev            # API em :3000 e site em http://localhost:5173
```

Painel local: `http://localhost:5173/acesso#<ADMIN_ACCESS_KEY>`.

Para gerar chaves aleatórias:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Testes

```bash
npm test            # API: 111 cenários (porteiro do painel, quadro, subtarefas, documentos, e-mail, mapa, relatório, pautas e relatório mensal, acessos, importação do Jira, IA com a Groq simulada)
npm run test:e2e    # navegador: 50 cenários no build de produção (a Groq é simulada por e2e/fake-groq.mjs) (site público e painel, como uma pessoa usaria)
```

No GitHub, os dois rodam sozinhos a cada push (`.github/workflows/ci.yml`).

## Deploy no Railway

1. **Um único serviço** a partir deste repositório, com **Root Directory vazio**: ele usa o `Dockerfile` e o `railway.json` da raiz. Não divida em serviços `web` e `server`. Com o repositório conectado, cada push no `main` faz deploy, e as migrações do banco rodam sozinhas.
2. Adicione um **PostgreSQL** e defina `DATABASE_URL=${{Postgres.DATABASE_URL}}`.
3. Adicione um **volume** montado em `/data` e defina `DATA_DIR=/data`.
4. Variáveis: `JWT_SECRET`, `ADMIN_ACCESS_KEY`, `ADMIN_NAME`, `MAIL_FROM`, a chave do provedor de e-mail (`RESEND_API_KEY` ou `BREVO_API_KEY`) e, para o “Importar com IA”, `GROQ_API_KEY`. Opcional: `SEED_DEMO=true` para criar projetos de demonstração.
5. Gere um domínio público. `PUBLIC_URL` é preenchida automaticamente pelo domínio do Railway; defina-a se usar domínio próprio.

## Pendências

- **Planta do campus**: o 3D usa a planta real (levantamento planialtimétrico UFS 2021 + guia de localização 2023 + satélite), em `web/src/shared/campus/layout.ts`. As alturas dos prédios são estimadas (o levantamento não traz altura) e podem ser ajustadas ali.
- Configurar o provedor de e-mail (domínio verificado no Resend, ou remetente verificado no Brevo).
