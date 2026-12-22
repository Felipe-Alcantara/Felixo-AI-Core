# O mesmo desenho existe em ASCII e em JSON.
titulo Loja online
direcao baixo

pessoa cliente "Cliente"

grupo loja "Loja" {
  tela site "Site" "Onde a pessoa escolhe e compra"
  servico api "API" "Confere e registra o pedido"
  servico avisos "Avisos" "Manda e-mail a cada etapa"
}

dados banco "Banco de dados" "Pedidos e produtos"
externo pagamento "Pagamento" "Cobra o cartão"

cliente -> site : compra
site -> api : envia o pedido
api -> pagamento : cobra
api -> banco : grava
api ..> avisos : pedido pago
