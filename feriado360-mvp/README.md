# Feriado360 — MVP público

PWA gratuito e sem login para consultar feriados de municípios brasileiros. As cidades favoritas ficam salvas no dispositivo.

## Executar localmente

1. Node.js 18 ou superior.
2. No diretório do projeto: `npm install`.
3. Copie `.env.example` para `.env`.
4. Para feriados municipais, configure pelo menos uma chave: `MUHBIANCO_API_KEY` ou `FERIADOS_API_TOKEN`.
5. Execute `npm start` e abra `http://localhost:3000`.

A pesquisa de municípios não exige chave de API. O servidor consulta primeiro o cadastro oficial do IBGE. Se o IBGE estiver indisponível ou retornar uma lista incompleta, tenta reconstruir o cadastro por UF usando a BrasilAPI. O identificador IBGE de sete dígitos é usado como chave para evitar confusão entre municípios homônimos.

## Fontes de feriados e validação cruzada

- **MuhBianco** (opcional, chave `MUHBIANCO_API_KEY`): feriados nacionais, estaduais e municipais, além de endpoint de cobertura municipal. A resposta pode incluir base legal, URL da fonte, nível de confiança e indicação de revisão.
- **FeriadosAPI** (opcional, chave `FERIADOS_API_TOKEN`): segunda fonte independente para feriados por código IBGE.
- **BrasilAPI** (sem chave): fonte complementar para feriados nacionais e estaduais. Não substitui uma fonte municipal.

O servidor consolida registros somente quando data, nome normalizado e tipo coincidem. Mantém a lista de fontes que confirmaram cada registro. Um evento recebe status **CONFIRMADO** quando foi marcado como revisado pela fonte ou quando aparece em pelo menos duas fontes independentes; recebe **REVISAR** quando aparece em apenas uma fonte. Se o mesmo feriado (mesmo nome e tipo) aparecer em datas diferentes entre fontes, recebe **DIVERGENTE** e as datas encontradas são exibidas. A paginação da FeriadosAPI é percorrida até o total informado (com limite defensivo de 20 páginas). O aplicativo não deve interpretar uma lista vazia como prova de que não há feriado municipal. Quando a cobertura municipal estiver ausente ou não publicada, essa limitação deve ser informada ao usuário.

As chaves são lidas exclusivamente pelo servidor e nunca são enviadas ao navegador. Consulte os termos, limites e preços de cada provedor antes de publicar o serviço.

## Recursos

- Busca por nome de município sem diferenciar acentos ou maiúsculas/minúsculas.
- Lista de resultados com município, UF e código IBGE.
- Tratamento de municípios homônimos por UF/código IBGE.
- Favoritos locais sem cadastro ou login.
- Calendário mensal e filtros por abrangência.
- Exibição de fontes e base legal quando fornecidas.
- Estrutura PWA para celular e computador.

## Limitações importantes

A cobertura de feriados municipais no Brasil não é uniforme entre provedores. A confirmação por múltiplas fontes é uma validação cruzada automatizada, não uma certificação jurídica: para uso oficial, a legislação municipal e o Diário Oficial continuam sendo a referência. Para decisões oficiais, confirme feriados municipais na legislação, nos decretos e no Diário Oficial da prefeitura. A comparação entre APIs aumenta a capacidade de detectar divergências, mas não transforma automaticamente dados de terceiros em informação legalmente verificada.

O resumo mensal automático com o aplicativo fechado ainda requer configurar Web Push (VAPID), armazenamento de inscrições por dispositivo e um agendador no servidor. A permissão local do navegador, sozinha, não dispara notificações futuras.


## Publicar na internet e instalar pelo site

O projeto está preparado para publicação como um único serviço web no Render, mantendo o servidor de API e o PWA no mesmo domínio.

1. Envie esta pasta para um repositório GitHub.
2. No Render, escolha **New → Blueprint** e conecte o repositório que contém `render.yaml`.
3. Crie o serviço `feriado360`. O Render instalará as dependências e iniciará `npm start`.
4. No painel do serviço, configure `MUHBIANCO_API_KEY` e/ou `FERIADOS_API_TOKEN` com chaves reais. Não coloque essas chaves no `index.html`.
5. Teste `https://SEU-ENDERECO.onrender.com/api/health`; deve retornar `{"ok":true,"app":"Feriado360"}`. Depois abra a página inicial.
6. Compartilhe o endereço HTTPS. Em navegadores compatíveis, use **Instalar app**. No iPhone/iPad, abra no Safari, toque em Compartilhar e escolha **Adicionar à Tela de Início**.

### Domínio próprio
Depois da publicação, conecte um domínio comprado por você nas configurações do serviço. O domínio e a publicação precisam ser configurados na conta de hospedagem; este pacote não cria uma URL pública sozinho.

### Observações sobre instalação
- A instalação PWA exige HTTPS (exceto `localhost` durante desenvolvimento).
- Em computadores e Android compatíveis, o navegador oferece instalação ou o botão do site inicia o fluxo.
- No iOS/iPadOS, a instalação é feita pelo menu Compartilhar do Safari.
- O PWA não exige conta e mantém cidades favoritas no armazenamento local do dispositivo.
- O resumo mensal push ainda exige inscrições Web Push e agendamento no servidor.
