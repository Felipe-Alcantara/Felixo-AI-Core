'use strict'

/** Tudo o que o projeto fictício diz, em cada idioma: o mesmo enredo do café, com as mesmas falas na mesma ordem. */

const negrito = (texto) => `\u001b[1m${texto}\u001b[22m`

const TEXTOS = {
  'pt-BR': {
    cafe: 'Café Três Nuvens',
    pasta: 'cafe-tres-nuvens',
    modelo: { id: 'demonstracao/imagem', nome: 'Modelo de demonstração' },
    descricaoDoCartaz: 'Cartaz da inauguração: uma xícara com três nuvens no céu do amanhecer',
    blocos: { briefing: 'Briefing', posts: 'Posts', cartaz: 'Cartaz', site: 'Site', textos: 'Textos', revisao: 'Revisão', tarefas: 'Tarefas do café' },
    briefing: 'Abre sábado, às 9h.\nTom acolhedor, de vizinho.\nPrimeira xícara grátis.\n\nFalta: site, cartaz e posts.',
    posts: 'Quarta: As xícaras chegaram. Falta só você.\n\nSexta: Amanhã o forno acende às 7h. A porta abre às 9h.\n\nSábado: Abrimos! A primeira xícara é por nossa conta.',
    cartaz: { titulo: 'Três Nuvens', data: 'Inauguração · sábado, 9h' },
    site: {
      menu: ['Cardápio', 'Horário', 'Endereço'],
      titulo: 'Um café mais perto do céu.',
      chamada: 'Abrimos sábado, às 9h. A primeira xícara é por nossa conta.',
      botao: 'Ver o cardápio',
      itens: [['Pão quente', 'Sai do forno às 9h e às 16h'], ['Café da serra', 'Moído na hora'], ['Mesa na calçada', 'Seu cachorro é bem-vindo']],
    },
    roteiros: {
      site: [
        ['pede', 'Monte o site do café seguindo a nota Briefing.'],
        ['pensa', 'Lendo o briefing', 1400],
        ['diz', 'O briefing pede tom acolhedor e o horário logo no topo.', 500],
        ['pensa', 'Escrevendo a página', 1700],
        ['diz', `Criei ${negrito('index.html')}, ${negrito('estilo.css')} e ${negrito('cardapio.js')}.`, 500],
        ['pensa', 'Conferindo no navegador', 2000],
        ['diz', 'Título, botão e cardápio aparecem certos no celular.', 500],
        ['pensa', 'Ajustando o rodapé', 1600],
        ['diz', 'Coloquei o endereço no rodapé, como a Revisão pediu.', 400],
        ['fim', `Site pronto em ${negrito('localhost:4173')}`],
      ],
      textos: [
        ['pede', 'Escreva os posts da semana de inauguração.'],
        ['pensa', 'Pensando no tom', 1900],
        ['diz', `${negrito('Quarta:')} As xícaras chegaram. Falta só você.`, 600],
        ['diz', `${negrito('Sexta:')} Amanhã o forno acende às 7h. A porta abre às 9h.`, 600],
        ['pensa', 'Encurtando o de sábado', 1500],
        ['diz', `${negrito('Sábado:')} Abrimos! A primeira xícara é por nossa conta.`, 400],
        ['fim', 'Três posts prontos para revisar.'],
      ],
      revisao: [
        ['pede', 'Confira o site e os posts contra o briefing.'],
        ['pensa', 'Comparando com o briefing', 3400],
        ['diz', 'Horário igual no site e nos posts.', 700],
        ['diz', 'Tom acolhedor, sem promessa exagerada.', 700],
        ['diz', `${negrito('Faltou')} o endereço no rodapé. Avisei o Site.`, 700],
        ['pensa', 'Conferindo de novo', 3300],
        ['diz', 'Endereço no rodapé. Tudo de acordo com o briefing.', 300],
        ['fim', 'Revisão terminada.'],
      ],
    },
    notion: {
      colunas: { nome: 'Nome', area: 'Área', prazo: 'Prazo' },
      estados: ['Não iniciada', 'Em andamento', 'Concluída'],
      areas: ['Site', 'Redes', 'Loja'],
      tarefas: ['Publicar o site do café', 'Escrever os posts da semana', 'Trocar o horário no mapa', 'Imprimir o cartaz da vitrine', 'Responder às mensagens da inauguração'],
    },
  },
  en: {
    cafe: 'Three Clouds Café',
    pasta: 'three-clouds-cafe',
    modelo: { id: 'demo/image', nome: 'Demo model' },
    descricaoDoCartaz: 'Opening day poster: a coffee cup with three clouds in the sunrise sky',
    blocos: { briefing: 'Brief', posts: 'Posts', cartaz: 'Poster', site: 'Website', textos: 'Copy', revisao: 'Review', tarefas: 'Café tasks' },
    briefing: 'Opens Saturday at 9 am.\nWarm, neighborly tone.\nFirst cup is free.\n\nNeeded: site, poster, posts.',
    posts: 'Wednesday: The cups are here. All we need is you.\n\nFriday: Tomorrow the oven goes on at 7. The door opens at 9.\n\nSaturday: We’re open! Your first cup is on us.',
    cartaz: { titulo: 'Three Clouds', data: 'Opening day · Saturday, 9 am' },
    site: {
      menu: ['Menu', 'Hours', 'Address'],
      titulo: 'A café closer to the sky.',
      chamada: 'We open Saturday at 9 am. Your first cup is on us.',
      botao: 'See the menu',
      itens: [['Warm bread', 'Out of the oven at 9 and at 4'], ['Mountain coffee', 'Ground to order'], ['Sidewalk tables', 'Your dog is welcome']],
    },
    roteiros: {
      site: [
        ['pede', 'Build the café website from the Brief note.'],
        ['pensa', 'Reading the brief', 1400],
        ['diz', 'The brief wants a warm tone and the hours right at the top.', 500],
        ['pensa', 'Writing the page', 1700],
        ['diz', `Created ${negrito('index.html')}, ${negrito('style.css')} and ${negrito('menu.js')}.`, 500],
        ['pensa', 'Checking in the browser', 2000],
        ['diz', 'Title, button and menu look right on a phone.', 500],
        ['pensa', 'Adjusting the footer', 1600],
        ['diz', 'Added the address to the footer, as Review asked.', 400],
        ['fim', `Website ready at ${negrito('localhost:4173')}`],
      ],
      textos: [
        ['pede', 'Write the posts for opening week.'],
        ['pensa', 'Thinking about the tone', 1900],
        ['diz', `${negrito('Wednesday:')} The cups are here. All we need is you.`, 600],
        ['diz', `${negrito('Friday:')} Tomorrow the oven goes on at 7. The door opens at 9.`, 600],
        ['pensa', 'Shortening the Saturday one', 1500],
        ['diz', `${negrito('Saturday:')} We’re open! Your first cup is on us.`, 400],
        ['fim', 'Three posts ready for review.'],
      ],
      revisao: [
        ['pede', 'Check the website and the posts against the brief.'],
        ['pensa', 'Comparing with the brief', 3400],
        ['diz', 'Same hours on the website and in the posts.', 700],
        ['diz', 'Warm tone, no overblown promises.', 700],
        ['diz', `${negrito('Missing:')} the address in the footer. Told Website.`, 700],
        ['pensa', 'Checking again', 3300],
        ['diz', 'Address is in the footer. Everything matches the brief.', 300],
        ['fim', 'Review done.'],
      ],
    },
    notion: {
      colunas: { nome: 'Name', area: 'Area', prazo: 'Due' },
      estados: ['Not started', 'In progress', 'Done'],
      areas: ['Website', 'Social', 'Shop'],
      tarefas: ['Publish the café website', 'Write the posts for the week', 'Update the hours on the map', 'Print the window poster', 'Reply to the opening day messages'],
    },
  },
}

module.exports = { TEXTOS }
