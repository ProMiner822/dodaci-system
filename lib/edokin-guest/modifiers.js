import {sections} from "./catalog.js";

// The extra portions below come from Cubicon's own Extra section on Wolt.
// The dish mappings and prices are for this private demo, not a live menu.
const extraItems=sections.find(s=>s.id==="c22").items;
const extra=(id,sku)=>{
 const dish=extraItems.find(d=>d.id===sku);
 return {id,label:`Extra ${dish.name.toLocaleLowerCase("sk-SK")} (${dish.portion})`,cents:dish.cents};
};
const chicken=extra("extra-chicken","d430e1d51949808b5730a515");
const flank=extra("extra-beef-flank","cc2eef662177140ebd637e08");
const shrimp=extra("extra-shrimp","53bd17f86648f56493c3827b");

export const PHO_WITH_SIDES=[
 "6560714e986a120004d4560b", // Pho 0.33 l
 "8913d4f78e374afaff75063d", // Pho bez mäsa
 "49ee1619eca53b8877af59ba", // Pho kuracie prsia
 "8029e6d4cd191284ea0eca87"  // Pho hovädzí flank
];
export const MODIFIERS={
 [PHO_WITH_SIDES[0]]:[chicken,flank],
 [PHO_WITH_SIDES[2]]:[chicken],
 [PHO_WITH_SIDES[3]]:[flank],
 "2bff47200a33ef0c40e04f3b":[chicken], // Ramen kuracie prsia
 "892e2f94b7bd0c3fc657b4bc":[flank], // Ramen hovädzí flank
 "3adfea1d6f0deae11acc454f":[chicken], // Tom Yum kuracie prsia
 "9448a6fcbcf35f3d74c3d16d":[shrimp], // Tom Yum krevety
 "28675d97d5217eea19a91f10":[chicken], // Nasi Goreng kuracie prsia
 "8cb4e099eded21ab53c930e2":[flank], // Nasi Goreng hovädzí flank
 "60fa1327a0103ab3f42955e5":[chicken], // Udon Bumbu Kacang kuracie prsia
 "bd14cb503bd5a7e3cd88bf11":[flank], // Udon Bumbu Kacang hovädzí flank
 "693f7d470c30ed28c44ac344":[chicken], // Kurací steak
 "13d40bcf3e27afe4aeeaf57f":[flank] // Hovädzí flank steak
};
