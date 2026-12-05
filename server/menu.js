// Produtos e adicionais que estavam publicados no cardápio anterior.
export function initialMenu(local) {
  return {
    name: "95 Burguer",
    open: local,
    hours: "",
    whatsapp: "5586999971901",
    logo: "https://drive.google.com/file/d/14TD3dztoBs8PIIxMdHBpe13tmuMkXS5_/view",
    estimate: "",
    minimum: 0,
    methods: ["dinheiro", "pix", "credito", "debito"],
    zones: local ? [{ name: "Centro (teste)", fee: 500 }] : [],
    categories: [{ id: "fwzdaVUqd1HqQGelFtLB", name: "Hambúrguer" }],
    products: [
      {
        id: "8jkakoXsibFaUZ4Tezfh",
        category: "fwzdaVUqd1HqQGelFtLB",
        name: "X bacon",
        description: "Hambúrguer com bacon no pão.",
        price: 2090,
        available: true,
        image: "",
        extras: [
          { name: "Ovo", price: 250 },
          { name: "Hambúrguer", price: 600 },
        ],
      },
    ],
  };
}
