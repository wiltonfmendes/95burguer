# 95 Burguer · Delivery

Aplicativo web de uma hamburgueria, em português, com cardápio, sacola, pedidos de entrega e painel da cozinha. A aplicação Node.js serve as páginas e a API na mesma origem. O PostgreSQL guarda os pedidos, o cardápio e as sessões da loja.

## Rodar no PC

No Windows com Node.js 24, dê dois cliques em **Iniciar delivery.cmd**. Mantenha a janela aberta e acesse o endereço que aparece nela. Depois de reiniciar o PC, use o mesmo arquivo para abrir o delivery com os dados salvos. Se preferir iniciar pelo terminal, rode nesta pasta:

```sh
npm ci
npm start
```

Abra [o cardápio local](http://127.0.0.1:3095) ou [o painel da cozinha](http://127.0.0.1:3095/admin). A primeira execução cria uma senha aleatória em `.local/senha-admin.txt`. Você também pode definir `ADMIN_PASSWORD` em um arquivo `.env`. O exemplo de configuração está em `.env.example`.

Sem `DATABASE_URL`, o computador usa PostgreSQL embarcado (PGlite) em `.local/database`. O processo atende apenas em loopback. Os dados permanecem após reiniciar. O primeiro carregamento local abre a loja com o bairro **Centro (teste)** e taxa de R$ 5,00 para experimentar o pedido.

## Fazer e atender um pedido

1. Escolha um produto. Marque os adicionais, escreva uma observação e ajuste a quantidade. A sacola fica salva neste navegador.
2. Confira o bairro e a taxa, preencha o endereço e escolha como pagar online. O cliente pode voltar por **Meus pedidos** para continuar o pagamento online ou acompanhar a entrega.
3. No painel, abra **Pedidos** e avance de recebido para em preparo, saiu para entrega e entregue. O cliente vê as mudanças com a página de acompanhamento aberta. Pedidos cancelados e entregues ficam no histórico.
4. Em **Cardápio**, cadastre, edite, ordene categorias e controle produtos, adicionais, preços e disponibilidade. Em **Loja e entrega**, configure horários informativos, abertura manual, bairros, taxas, valor mínimo e previsão de entrega.
   Para fazer uma oferta, edite o produto, marque **Em promoção**, informe um preço menor que o normal e salve. A seção **Promoções** reúne os itens disponíveis em oferta. Ao desmarcar a opção e salvar, o produto volta ao preço normal.
5. O botão de WhatsApp em **Informações de entrega** e no acompanhamento permite conversar com a loja. O pedido já está registrado quando o cliente recebe o número de confirmação.

### Atalhos e turnos da cozinha

O botão no topo do painel abre ou fecha a loja para novos pedidos. Salve ao menos um bairro antes de abrir. Em **Cardápio**, use **Visível** ou **Oculto** para incluir ou retirar um produto sem apagar o cadastro. Os dois controles salvam na hora.

Em **Pedidos**, use **Em andamento**, **Histórico** ou **Todos** e selecione uma noite. A fila inicial inclui todas as datas. Cada noite começa às 6h e termina antes das 6h do dia seguinte, no horário de Brasília. Um pedido de sábado às 2h faz parte da noite de sexta.

Em **Resumo**, filtre por noite, últimas 7 ou 30 noites ou intervalo de até 92 noites. O faturamento bruto soma os pagamentos online reais confirmados de pedidos não cancelados, agrupados pelo momento do pedido. Inclui a entrega. O ticket médio divide esse total pelos pedidos pagos. Confira custos, tarifas e estornos separadamente. Para usar os totais em uma planilha, toque em **Baixar resumo por noite (.csv)**.

O relatório de visitas começa na ativação. Uma sessão de navegação usa um identificador aleatório temporário por aba. A medição relaciona esse identificador ao número do pedido para conferir o pagamento, sem copiar dados de contato ou endereços IP para as tabelas de visitas. Após 30 minutos sem atividade, uma visita sem compra entra na contagem de abandono. A confirmação posterior de um pagamento pode alterar esse resultado. As visitas são agrupadas pela entrada no site, por isso a quantidade de visitas com compra pode diferir da quantidade de pedidos.

O cliente pode desativar a medição em **Privacidade das visitas**, no rodapé. O navegador pode bloqueá-la. Com visitas ativas, o servidor descarta diariamente os registros de medição com mais de 90 dias. O relatório de vendas usa os pedidos existentes, inclusive anteriores à medição de visitas.

### Fotos pelo celular

Em **Cardápio**, toque na miniatura do produto. Escolha **Tirar foto** ou **Galeria**, ajuste a posição com o dedo e use **Mostrar inteira** para enquadrar uma garrafa, por exemplo. Toque em **Usar foto** e depois em **Salvar foto**. Para um produto novo use **+ Produto**, preencha os dados e toque em **Salvar**.

Para trocar o logotipo, vá a **Loja e entrega**, selecione a imagem e finalize com **Salvar configurações**. A opção **Remover** restaura a aparência padrão depois de salvar. O campo para usar um link continua disponível.

O navegador prepara o enquadramento antes do envio. O servidor valida a imagem, descarta os metadados e grava duas versões WebP no PostgreSQL do Supabase em `delivery95.photos`. A mesma transação atualiza o cardápio e remove os arquivos que deixaram de ser usados. Somente a loja autenticada pode gravar imagens. As fotos publicadas são públicas e podem permanecer em cache por até um dia.

### Ícone da aba e tema do painel

Em **Loja e entrega**, procure **Ícone da aba** logo abaixo do logotipo. Toque em **Galeria** ou **Tirar foto**, ajuste o recorte e toque em **Usar foto**. Confira a prévia com o nome da loja e toque em **Salvar configurações** no fim da página. Para recuperar o ícone padrão, toque em **Voltar ao ícone original** e salve.

O ícone aparece na aba do navegador, tanto no cardápio quanto no painel. É independente do logotipo. O painel e a loja compartilham a preferência de tema no navegador. Use o botão no rodapé para alternar entre claro e escuro. As comandas continuam em preto sobre branco.

### Banner da página inicial

Em **Banner**, escolha um modelo e edite o título, o destaque e a mensagem. Para trocar a imagem, toque em **Tirar foto** ou **Galeria**. Deixe a parte principal do lanche à direita, ajuste o zoom e toque em **Usar foto**.

Escolha se o botão abre o cardápio, as promoções ou um produto. Para um aviso, use **Não mostrar botão**. Confira a prévia e toque em **Publicar banner**. Para desfazer uma campanha, escolha **Restaurar banner original** e publique de novo.

Cadastre os descontos em **Cardápio**. O banner só divulga a oferta. Se o produto sair do cardápio ou não houver promoções, o botão abre o cardápio completo.

A loja abre no tema escuro. O cliente pode mudar o tema no rodapé e a escolha fica salva no navegador.

### Reenviar o acompanhamento e imprimir a comanda

No painel **Pedidos**, em andamento ou no histórico, confira o nome e o número do pedido. **Copiar link** copia o acompanhamento individual. **WhatsApp** abre uma mensagem para o telefone informado na compra. Confira o destinatário antes de enviar. Quem recebe o link consegue ver o acompanhamento sem senha.

Em **Comanda**, escolha a bobina de **58 mm** ou **80 mm**. A preferência fica salva neste navegador. Use **Imprimir** com a mesma largura no driver da impressora, escala de 100%, sem margens, cabeçalhos ou rodapés. **Baixar PDF** gera um arquivo com o comprimento ajustado ao pedido. A impressão não altera a etapa, e a comanda não tem valor fiscal.

## Mercado Pago · Pix, crédito à vista e débito

A loja aceita somente **Pix online** e **Cartão online** pelo Mercado Pago. Sem um provedor de pagamento ativo, o cliente pode consultar o cardápio e montar a sacola, mas não consegue finalizar o pedido. Para [Pix online](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/pix), o servidor cria uma cobrança de 30 minutos e apresenta o Copia e Cola e o QR Code no próprio site. O QR Code é gerado localmente a partir do texto do Mercado Pago. O cliente pode voltar pelo menu **Meus pedidos**. Para cartões, a loja abre o [Checkout Pro](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/create-order). O débito depende dos cartões habilitados no checkout. O site não recebe os dados do cartão.

1. Em **Suas integrações** no [Mercado Pago Developers](https://www.mercadopago.com.br/developers/panel/app), crie ou selecione a aplicação de Checkout Pro da loja. Escolha **Teste** nas [credenciais](https://www.mercadopago.com.br/developers/pt/docs/your-integrations/credentials) e copie o **Access Token**. O prefixo da credencial pode ser igual nos dois ambientes.
2. No Render, em **Environment**, adicione `MERCADOPAGO_ACCESS_TOKEN` com o token de teste e clique em **Save and deploy**. O ambiente padrão é `test`. Não compartilhe o token e não o publique no GitHub. A presença do token seleciona o Mercado Pago automaticamente. Se existir uma variável `PAYMENT_PROVIDER`, defina-a como `mercadopago`.
3. Em uma janela privada, sem login no Mercado Pago, teste o cartão e o retorno ao acompanhamento. Em **Pix online · Teste**, toque em **Simular Pix**. O [cenário de teste APRO](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/integration-test/pix) usa dados fictícios e simula aprovação automaticamente. Não transfira dinheiro nem use o app do banco no teste. Os pedidos aprovados no teste recebem a indicação **TESTE · Não entregar**. Confira se o pedido só aparece na cozinha após a confirmação.
4. Para receber de verdade, finalize os testes e confira a titularidade da conta, as taxas e a disponibilidade de Pix e débito. Na mesma atualização, substitua o token pelo de produção e adicione `MERCADOPAGO_MODE=live`. Uma divergência entre o ambiente e a identificação da order impede o redirecionamento.

O retorno padrão é pelo domínio `https://95burguer.com`. Em outra instalação, ajuste `PUBLIC_URL` para a origem HTTPS da loja. A validade do checkout de cartões é de 15 minutos. O servidor usa uma chave de idempotência por tentativa. Para liberar a cozinha, [consulta a order](https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-pro/get-order/get) e confere o identificador, a referência local, o recebedor, a moeda BRL, os valores e os estados `processed` e `accredited`. A URL de retorno não comprova pagamento.

**Notificações recomendadas para produção** — em [Webhooks](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/notifications), configure o evento de Orders para `https://95burguer.com/api/mercadopago/webhook` no ambiente correto. Salve a assinatura secreta como `MERCADOPAGO_WEBHOOK_SECRET` no Render. Só notificações assinadas acionam a consulta. Sem o webhook, o servidor verifica os pagamentos enquanto está ativo, em intervalos de segundos e depois a cada 15 minutos até 24 horas após o vencimento. Se o servidor estiver suspenso, as verificações periódicas são retomadas quando ele acordar.

**Estornos** — cancelar na cozinha só altera o pedido no site. Faça o estorno no painel do Mercado Pago usando a referência exibida no pedido. Resolva pedidos pendentes antes de trocar as credenciais. Para suspender novos pagamentos online mantendo a consulta aos pendentes, use `PAYMENT_PROVIDER=disabled` e mantenha as credenciais.

## Alternativa com Stone e Pagar.me

A conta precisa ter acesso ao [Checkout Pagar.me v5](https://docs.pagar.me/reference/checkout-response) com Pix e cartão de crédito. Confira a habilitação com a Stone. O código da maquininha e a chave Pix da loja não servem para autenticar a API.

1. No [painel do provedor](https://devcenter.stone.com.br/stone-v5-chaves-de-acesso), selecione o modo de teste e copie a chave secreta iniciada por `sk_test_`.
2. No serviço web do Render, abra **Environment**, adicione `STONE_SECRET_KEY` com esse valor e `PAYMENT_PROVIDER=stone`, salve e publique. Para testar localmente, coloque as variáveis em `.env`. Nunca publique a chave no GitHub ou no navegador.
3. Reabra o cardápio e escolha **Pix ou crédito online · Teste**. Simule um Pix e um cartão no ambiente de teste. Confira se o total inclui a entrega e se a cozinha só recebe pedidos confirmados, com a indicação de teste. Verifique também uma recusa. Consulte o [guia de teste do checkout](https://docs.pagar.me/docs/checkout_pagarme_skill_order).
4. Antes de vender, confira a conta recebedora, as taxas e os meios habilitados. Finalize os testes pendentes. A chave de produção ativa cobranças reais. Sem um provedor ativo, novos pedidos ficam bloqueados.

O servidor cria um [link de uso único](https://docs.pagar.me/reference/criar-link) com validade de 15 minutos, crédito à vista ou Pix válido por 10 minutos após a geração do QR Code. Os dados do cartão ficam com o provedor. O retorno usa o domínio da loja.

O servidor [consulta o link](https://docs.pagar.me/reference/obter-link) com a chave secreta e confere a identificação, o total em centavos e a sessão paga. O retorno do navegador não aprova pedidos. Não é necessário cadastrar webhook para esse fluxo. A verificação ocorre a cada poucos segundos enquanto o servidor está ativo. Após 15 minutos do vencimento do link, a consulta passa a cada 15 minutos até 24 horas depois do vencimento. Se o servidor estiver suspenso, a verificação volta quando o serviço acordar. Mantenha a fila da cozinha aberta durante o atendimento e use um servidor sempre ativo para operação comercial.

**Cancelamento e estorno** — cancelar na cozinha altera o pedido local. Faça e confira o estorno no painel do provedor. Em caso de débito sem confirmação, confira o pedido pelo número e valor antes de cobrar novamente. Resolva pagamentos pendentes antes de trocar a conta ou retirar a chave.

## Dados iniciais da loja

O catálogo inicial preserva os identificadores da categoria e do produto publicados no Firebase do 95 Burguer. Inclui X bacon a R$ 20,90, ovo a R$ 2,50 e hambúrguer extra a R$ 6,00, além do contato e do link de logo cadastrados. A fotografia do produto é ilustrativa e pode ser substituída no painel. A carga inicial acontece apenas quando o banco está vazio. Alterações posteriores são feitas no painel deste aplicativo. A sincronização com o Firebase antigo termina nessa cópia inicial.

## Publicar no Render com Supabase

1. Crie ou selecione um projeto PostgreSQL no Supabase. No menu **Connect**, copie a URI do **Session pooler**. Use uma conta do banco com permissão para criar o esquema `delivery95` e tabelas. Codifique caracteres especiais da senha na URI. Ative TLS com verificação de certificado conforme as instruções do projeto. Se precisar de uma CA própria, use o certificado fornecido pelo Supabase e a variável do Node `NODE_EXTRA_CA_CERTS`.
2. Coloque esta versão em um repositório que o Render possa ler. Crie um Blueprint apontando para `render.yaml`. Também é possível criar um Web Service Node manualmente com build `npm ci --omit=dev`, início `npm start` e health check `/health`.
3. Configure os segredos `DATABASE_URL` e `ADMIN_PASSWORD`. A senha do painel é obrigatória e aceita até 8 caracteres. Use os 8 com uma combinação aleatória e exclusiva. O Blueprint define `NODE_ENV=production`. O servidor usa a porta entregue pelo Render e cria suas tabelas no primeiro início.
4. Entre em `/admin`. Uma base nova de produção começa com a loja fechada. Cadastre bairros e taxas reais, confira o cardápio e o provedor de pagamento, informe a previsão de entrega e abra a loja. Faça um pedido de conferência pelo endereço HTTPS do serviço.

A API acessa o banco pelo servidor. O esquema `delivery95` é privado e deve ficar fora dos esquemas expostos pela Data API do Supabase. A senha administrativa, a conexão e os dados locais ficam fora do Git. A aplicação calcula os valores em centavos, registra uma cópia dos itens vendidos e reconhece reenvios da mesma tentativa. O link de acompanhamento mostra o resumo do pedido e a etapa. Endereço e telefone ficam no painel autenticado.

Consulte a [documentação de serviços Node do Render](https://render.com/docs/deploy-node-express-app) e as [opções de conexão do Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres).

## Verificação

```sh
npm test
```

O teste de integração usa um banco temporário. Ele verifica valores, adicionais, bairro, sessão da cozinha, transições de status, reenvio simultâneo, conflito de edição, fechamento da loja e persistência após reabrir o banco.

## Recursos visuais

As fotos ilustrativas são servidas localmente em WebP. A fonte Barlow Condensed e os ícones Lucide têm licenças na pasta `public/media`. [Foto da capa](https://images.unsplash.com/photo-1568901346375-23c9450c58cd) e [foto do lanche](https://images.unsplash.com/photo-1550547660-d9450f859349).
