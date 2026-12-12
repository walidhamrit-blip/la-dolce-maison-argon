export type Lang = 'en' | 'ar';

export interface Product {
  id: number;
  name: { en: string; ar: string };
  desc: { en: string; ar: string };
  cat: 'oriental' | 'floral' | 'fresh' | 'woody' | 'musk';
  price: number;
  oldPrice?: number;
  img: string;
  badge?: { en: string; ar: string };
  rating: number;
  reviews: number;
  intensity: number;
  notes: { top: {en:string;ar:string}; heart: {en:string;ar:string}; base: {en:string;ar:string} };
}

export const PRODUCTS: Product[] = [
  { id:1, name:{en:'Oud Impérial', ar:'العود الإمبراطوري'}, desc:{en:'Smoked Cambodian oud wrapped in saffron and black rose. A signature of evenings in old Tripoli.', ar:'عود كمبودي مدخّن يلتفّ بالزعفران والورد الأسود. توقيع أمسيات طرابلس القديمة.'}, cat:'oriental', price:185, oldPrice:220, img:'/images/collection-oud.jpg', badge:{en:'Bestseller', ar:'الأكثر مبيعاً'}, rating:5, reviews:214, intensity:5, notes:{ top:{en:'Saffron · Cardamom', ar:'زعفران · هيل'}, heart:{en:'Cambodian Oud · Black Rose', ar:'عود كمبودي · ورد أسود'}, base:{en:'Amber · Leather · Musk', ar:'عنبر · جلد · مسك'} } },
  { id:2, name:{en:'Fleur de Tripoli', ar:'زهرة طرابلس'}, desc:{en:'Jasmine picked at dawn, Taif rose and orange blossom from the coastal gardens of Al-Mina.', ar:'ياسمين يُقطف عند الفجر وورد طائفي وزهر برتقال من حدائق الميناء الساحلية.'}, cat:'floral', price:145, img:'/images/collection-floral.jpg', badge:{en:'New', ar:'جديد'}, rating:5, reviews:167, intensity:3, notes:{ top:{en:'Bergamot · Neroli', ar:'برغموت · نيرولي'}, heart:{en:'Jasmine · Taif Rose', ar:'ياسمين · ورد طائفي'}, base:{en:'White Musk · Sandalwood', ar:'مسك أبيض · صندل'} } },
  { id:3, name:{en:'Ambre de Minuit', ar:'عنبر منتصف الليل'}, desc:{en:'Warm amber melting into vanilla bourbon and tonka — like candlelight on warm stone.', ar:'عنبر دافئ يذوب في فانيليا البوربون وحبوب التونكا — كشموع على حجر دافئ.'}, cat:'woody', price:165, img:'/images/product-2.jpg', rating:4, reviews:98, intensity:4, notes:{ top:{en:'Cinnamon · Pink Pepper', ar:'قرفة · فلفل وردي'}, heart:{en:'Amber · Labdanum', ar:'عنبر · لابدانوم'}, base:{en:'Vanilla Bourbon · Tonka', ar:'فانيليا بوربون · تونكا'} } },
  { id:4, name:{en:'Brume Marine', ar:'ضباب البحر'}, desc:{en:'Sea spray, green fig and lemon zest. The Mediterranean breeze bottled at golden hour.', ar:'رذاذ البحر والتين الأخضر وقشر الليمون. نسيم المتوسط في زجاجة عند الغروب.'}, cat:'fresh', price:125, img:'/images/product-3.jpg', rating:5, reviews:143, intensity:2, notes:{ top:{en:'Sea Salt · Lemon Zest', ar:'ملح بحر · ليمون'}, heart:{en:'Fig Leaf · Neroli', ar:'ورق تين · نيرولي'}, base:{en:'Cedar · Aquatic Musk', ar:'أرز · مسك مائي'} } },
  { id:5, name:{en:'Musc Blanc Dolce', ar:'المسك الأبيض الحلو'}, desc:{en:'Our namesake. Creamy white musk, almond milk and a whisper of honeyed iris.', ar:'اسمنا نفسه. مسك أبيض كريمي وحليب لوز ولمسة سوسن بالعسل.'}, cat:'musk', price:135, img:'/images/product-1.jpg', badge:{en:'Iconic', ar:'أيقوني'}, rating:5, reviews:301, intensity:3, notes:{ top:{en:'Aldehydes · Pear', ar:'ألدهيدات · كمثرى'}, heart:{en:'Almond Milk · Iris', ar:'حليب لوز · سوسن'}, base:{en:'White Musk · Cashmere', ar:'مسك أبيض · كشمير'} } },
  { id:6, name:{en:'Santal Soleil', ar:'صندل الشمس'}, desc:{en:'Creamy sandalwood warmed by cardamom and sunlit fig — an embrace that lasts all day.', ar:'صندل كريمي يدفّئه الهيل والتين المشمس — عناق يدوم طوال اليوم.'}, cat:'woody', price:155, oldPrice:180, img:'/images/hero-perfume.jpg', rating:4, reviews:76, intensity:3, notes:{ top:{en:'Cardamom · Fig', ar:'هيل · تين'}, heart:{en:'Sandalwood · Violet', ar:'صندل · بنفسج'}, base:{en:'Cedar · Amberwood', ar:'أرز · خشب العنبر'} } },
  { id:7, name:{en:'Rose de Damas', ar:'وردة دمشق'}, desc:{en:'Damask rose layered with peony, lychee and soft patchouli. Romance in its purest form.', ar:'وردة دمشقية مع الفاوانيا والليتشي وباتشولي ناعم. الرومانسية في أنقى صورها.'}, cat:'floral', price:149, img:'/images/story-woman.jpg', rating:5, reviews:189, intensity:4, notes:{ top:{en:'Lychee · Bergamot', ar:'ليتشي · برغموت'}, heart:{en:'Damask Rose · Peony', ar:'ورد دمشقي · فاوانيا'}, base:{en:'Patchouli · Musk', ar:'باتشولي · مسك'} } },
  { id:8, name:{en:'Encens Royal', ar:'البخور الملكي'}, desc:{en:'Frankincense, myrrh and dark honey resin — sacred, smoky, unforgettable.', ar:'لبان ومرّ ورِقّة عسل داكنة — مقدّس ومدخّن ولا يُنسى.'}, cat:'oriental', price:195, img:'/images/atelier.jpg', badge:{en:'Limited', ar:'إصدار محدود'}, rating:5, reviews:87, intensity:5, notes:{ top:{en:'Frankincense · Elemi', ar:'لبان · إليمي'}, heart:{en:'Myrrh · Honey Resin', ar:'مرّ · عسل راتنجي'}, base:{en:'Oud · Benzoin · Amber', ar:'عود · جاوي · عنبر'} } },
];

export const COLLECTIONS = [
  { id:'oriental', en:'Oriental Nights', ar:'ليالي شرقية', img:'/images/collection-oud.jpg', enSub:'Oud · Saffron · Incense', arSub:'عود · زعفران · بخور', descEn:'Deep, smoky and regal — perfumes built for grand evenings.', descAr:'عميقة ومدخّنة وملكية — عطور صُنعت للأمسيات الكبرى.' },
  { id:'floral', en:'Gardens of Al-Mina', ar:'حدائق الميناء', img:'/images/collection-floral.jpg', enSub:'Jasmine · Rose · Neroli', arSub:'ياسمين · ورد · نيرولي', descEn:'Luminous florals inspired by coastal jasmine gardens at dawn.', descAr:'زهور مشرقة مستوحاة من حدائق الياسمين الساحلية عند الفجر.' },
  { id:'fresh', en:'Mediterranean Light', ar:'نور المتوسط', img:'/images/product-3.jpg', enSub:'Sea Salt · Fig · Citrus', arSub:'ملح بحر · تين · حمضيات', descEn:'Fresh, airy scents that carry the breeze off the Tripoli corniche.', descAr:'عطور منعشة تحمل نسيم كورنيش طرابلس البحري.' },
  { id:'woody', en:'Warm Woods', ar:'أخشاب دافئة', img:'/images/hero-perfume.jpg', enSub:'Sandal · Cedar · Amber', arSub:'صندل · أرز · عنبر', descEn:'Creamy woods and golden amber for skin that lingers in memory.', descAr:'أخشاب كريمية وعنبر ذهبي لعطر يبقى في الذاكرة.' },
];

export const T: Record<string, {en:string; ar:string}> = {
  tagline:{en:'Maison de Parfum — Tripoli', ar:'دار العطور — طرابلس'},
  navShop:{en:'Boutique', ar:'المتجر'},
  navCollections:{en:'Collections', ar:'المجموعات'},
  navAtelier:{en:'Atelier', ar:'المشغل'},
  navMaison:{en:'The Maison', ar:'الدار'},
  navVisit:{en:'Visit Us', ar:'زورونا'},
  cart:{en:'Cart', ar:'السلة'},
  heroKicker:{en:'TRIPOLI · EST. 2016 · HAUTE PARFUMERIE', ar:'طرابلس · منذ ٢٠١٦ · عطور راقية'},
  heroTitle1:{en:'La Dolce', ar:'لا دولتشي'},
  heroTitle2:{en:'Maison', ar:'ميزون'},
  heroSub:{en:'Scents composed like music on the Mediterranean shore — oud, jasmine and sea salt from the old city of Tripoli.', ar:'عطور تُؤلَّف كالموسيقى على ضفاف المتوسط — عود وياسمين وملح بحر من طرابلس القديمة.'},
  heroCta:{en:'Shop the Boutique', ar:'تسوقوا المتجر'},
  heroCta2:{en:'Discover the Maison', ar:'اكتشفوا الدار'},
  scroll:{en:'Scroll to enter', ar:'مرّروا للدخول'},
  collectionsKicker:{en:'01 — The Collections', ar:'٠١ — المجموعات'},
  collectionsTitle:{en:'Four worlds, one signature', ar:'أربعة عوالم وتوقيع واحد'},
  collectionsSub:{en:'Drag your gaze across the Mediterranean — each collection is a chapter, each bottle a story told on skin.', ar:'أطلقوا نظركم عبر المتوسط — كل مجموعة فصل، وكل زجاجة قصة تُروى على البشرة.'},
  shopKicker:{en:'02 — The Boutique', ar:'٠٢ — المتجر'},
  shopTitle:{en:'Begin your ritual', ar:'ابدأوا طقوسكم'},
  shopSub:{en:'Hand-blended in small batches in Tripoli. Natural essences, 22% parfum concentration, macerated for six weeks.', ar:'تُخلط يدوياً على دفعات صغيرة في طرابلس. خلاصات طبيعية وتركيز عطر ٢٢٪، تُعتّق ستة أسابيع.'},
  all:{en:'All', ar:'الكل'}, oriental:{en:'Oriental', ar:'شرقي'}, floral:{en:'Floral', ar:'زهري'}, fresh:{en:'Fresh', ar:'منعش'}, woody:{en:'Woody', ar:'خشبي'}, musk:{en:'Musk', ar:'مسك'},
  addCart:{en:'Add to Cart', ar:'أضيفوا إلى السلة'},
  quickView:{en:'Quick View', ar:'عرض سريع'},
  searchPh:{en:'Search a scent…', ar:'ابحثوا عن عطر…'},
  noResults:{en:'No scent matches your search yet.', ar:'لا عطر يطابق بحثكم بعد.'},
  atelierKicker:{en:'03 — The Atelier', ar:'٠٣ — المشغل'},
  atelierTitle:{en:'Anatomy of a Dolce scent', ar:'تشريح عطر دولتشي'},
  atelierSub:{en:'Click each layer to explore how our perfumers build depth — from first sparkle to the trail that remains.', ar:'انقروا كل طبقة لاكتشاف كيف يبني عطّارونا العمق — من أول لمعة إلى الأثر الباقي.'},
  topNotes:{en:'Top Notes', ar:'النفحات العليا'}, heartNotes:{en:'Heart Notes', ar:'نفحات القلب'}, baseNotes:{en:'Base Notes', ar:'النفحات الأساسية'},
  topDesc:{en:'The first impression — bright, volatile, gone in fifteen minutes yet unforgettable.', ar:'الانطباع الأول — مشرق ومتطاير يختفي في خمس عشرة دقيقة لكنه لا يُنسى.'},
  heartDesc:{en:'The soul of the perfume. Flowers, woods and spices that unfold for hours on warm skin.', ar:'روح العطر. زهور وأخشاب وتوابل تنفتح لساعات على البشرة الدافئة.'},
  baseDesc:{en:'The memory. Amber, musk and oud that stay on fabric and in rooms long after you leave.', ar:'الذاكرة. عنبر ومسك وعود يبقون على القماش وفي الغرف بعد رحيلكم.'},
  maisonKicker:{en:'04 — The Maison', ar:'٠٤ — الدار'},
  maisonTitle:{en:'Born between sea & souk', ar:'وُلدت بين البحر والسوق'},
  maisonP1:{en:'La Dolce Maison opened its doors in Tripoli’s old city, where jasmine sellers still call at dawn and the scent of orange blossom drifts from courtyard to courtyard. Our founder, a third-generation perfumer, began blending in a copper workshop above the soap souks.', ar:'افتتحت دار لا دولتشي أبوابها في طرابلس القديمة، حيث ينادي بائعو الياسمين عند الفجر ويعبق زهر البرتقال من ساحة إلى أخرى. بدأ مؤسسها، عطّار من الجيل الثالث، الخلط في مشغل نحاسي فوق أسواق الصابون.'},
  maisonP2:{en:'Today every bottle is still blended, rested and hand-filled in Tripoli — then sealed with gold and sent to boutiques and homes across the Mediterranean and the Gulf.', ar:'اليوم ما تزال كل زجاجة تُخلط وتُعتّق وتُملأ يدوياً في طرابلس — ثم تُختم بالذهب وتُرسل إلى المتاجر والمنازل عبر المتوسط والخليج.'},
  quizKicker:{en:'05 — Scent Finder', ar:'٠٥ — مكتشف العطر'},
  quizTitle:{en:'Find your signature', ar:'اعثروا على توقيعكم'},
  quizSub:{en:'Three questions. One scent that feels like it was made only for you.', ar:'ثلاثة أسئلة. عطر واحد كأنه صُنع لكم وحدكم.'},
  q1:{en:'Your ideal evening?', ar:'مسيتكم المثالي؟'}, q1a:{en:'Seaside breeze at sunset', ar:'نسيم البحر عند الغروب'}, q1b:{en:'A jasmine garden party', ar:'حفل في حديقة ياسمين'}, q1c:{en:'Candlelit old-city dinner', ar:'عشاء على الشموع في المدينة القديمة'},
  q2:{en:'How do you want to be remembered?', ar:'كيف تريدون أن تُذكروا؟'}, q2a:{en:'Fresh & luminous', ar:'منعش ومشرق'}, q2b:{en:'Soft & romantic', ar:'ناعم ورومانسي'}, q2c:{en:'Warm & magnetic', ar:'دافئ وجذاب'},
  q3:{en:'Pick a texture', ar:'اختاروا ملمساً'}, q3a:{en:'Cool linen', ar:'كتّان بارد'}, q3b:{en:'Silk & petals', ar:'حرير وبتلات'}, q3c:{en:'Watered velvet', ar:'مخمل مبلل'},
  quizResult:{en:'Your signature scent', ar:'عطركم المميز'}, quizAgain:{en:'Retake', ar:'أعدوا المحاولة'},
  visitKicker:{en:'06 — Visit the Boutique', ar:'٠٦ — زوروا المتجر'},
  visitTitle:{en:'In the heart of Tripoli', ar:'في قلب طرابلس'},
  visitAddr:{en:'Al-Mina Corniche, Old City Entrance\nTripoli, Lebanon', ar:'كورنيش الميناء، مدخل المدينة القديمة\nطرابلس، لبنان'},
  hours:{en:'Open Daily 10:00 — 22:00\nFriday 14:00 — 22:00', ar:'يومياً ١٠:٠٠ — ٢٢:٠٠\nالجمعة ١٤:٠٠ — ٢٢:٠٠'},
  directions:{en:'Get Directions', ar:'الاتجاهات'},
  book:{en:'Book a Private Tasting', ar:'احجزوا تذوّقاً خاصاً'},
  newsletterTitle:{en:'Letters from the Maison', ar:'رسائل من الدار'},
  newsletterSub:{en:'New essences, private sales and stories from the atelier — twice a month, never more.', ar:'خلاصات جديدة وتخفيضات خاصة وقصص من المشغل — مرتين شهرياً فقط.'},
  subscribe:{en:'Subscribe', ar:'اشتركوا'},
  emailPh:{en:'Your email address', ar:'بريدكم الإلكتروني'},
  footerAbout:{en:'Haute parfumerie blended by hand in Tripoli since 2016.', ar:'عطور راقية تُخلط يدوياً في طرابلس منذ ٢٠١٦.'},
  yourCart:{en:'Your Cart', ar:'سلتكم'},
  emptyCart:{en:'Your cart is empty — let your ritual begin.', ar:'سلتكم فارغة — لنبدأ طقوسكم.'},
  subtotal:{en:'Subtotal', ar:'المجموع الفرعي'},
  shipping:{en:'Complimentary shipping over $150', ar:'شحن مجاني فوق ١٥٠$'},
  checkout:{en:'Checkout', ar:'إتمام الشراء'},
  orderDone:{en:'Shukran! Your order is confirmed. A confirmation letter is on its way.', ar:'شكراً! تم تأكيد طلبكم. رسالة تأكيد في طريقها إليكم.'},
  close:{en:'Close', ar:'إغلاق'},
  orderUnavailable:{en:'Online ordering is not active yet. Your cart stays on this device.', ar:'الطلب عبر الإنترنت غير مفعّل بعد. ستبقى سلتكم على هذا الجهاز.'},
  newsletterUnavailable:{en:'Newsletter signup will open soon.', ar:'سيُفتح الاشتراك في الرسائل قريباً.'},
  bookingUnavailable:{en:'Online booking is coming soon.', ar:'الحجز عبر الإنترنت قريباً.'},
  size50:{en:'50 ml', ar:'٥٠ مل'}, size100:{en:'100 ml', ar:'١٠٠ مل'},
  intensity:{en:'Intensity', ar:'التركيز'},
};

export const TESTIMONIALS = [
  { en:'Oud Impérial is the scent of my grandmother’s evenings — saffron, smoke and love. I have never found another like it.', ar:'العود الإمبراطوري هو عطر أمسيات جدتي — زعفران ودخان وحب. لم أجد مثله أبداً.', name:{en:'Layla H.', ar:'ليلى ح.'}, meta:{en:'Tripoli · Verified buyer', ar:'طرابلس · مشترية موثّقة'} },
  { en:'It lasted from morning meetings to a wedding at night. Three strangers asked what I was wearing.', ar:'دام من اجتماعات الصباح إلى عرس في المساء. سألني ثلاثة غرباء عمّا أرتدي.', name:{en:'Omar K.', ar:'عمر ك.'}, meta:{en:'Beirut · Verified buyer', ar:'بيروت · مشترٍ موثّق'} },
  { en:'The boutique itself smells like a dream — jasmine through the door, gold light, and time slowing down.', ar:'المتجر نفسه يفوح كالحلم — ياسمين عند الباب وضوء ذهبي والوقت يتباطأ.', name:{en:'Sofia M.', ar:'صوفيا م.'}, meta:{en:'Paris · Visited Tripoli', ar:'باريس · زارت طرابلس'} },
];
