import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform, useSpring, AnimatePresence } from 'framer-motion';
import { ShoppingBag, Heart, Search, X, Plus, Minus, Trash2, Star, ArrowRight, ArrowLeft, ChevronDown, MapPin, Sparkles, Leaf, FlaskConical, Gift, Check, Globe, Menu, Play, Sun, Moon } from 'lucide-react';
import { COLLECTIONS, TESTIMONIALS, T, type Lang } from './lib/data';
import { catalogSource } from './lib/catalog/demo-source';
import { filterDemoProducts, toDemoView, type DemoViewProduct } from './lib/catalog/demo-view';
import type { CatalogLoadState, Category } from './lib/catalog/model';
import { getInitialTheme, saveTheme, type Theme } from './lib/theme';

type CartItem = { id: string; size: '50' | '100'; qty: number };
const priceFor = (p: DemoViewProduct, size: '50'|'100') => size === '50' ? p.demoPrice50 : p.price;
const fmt = (n: number) => `$${n.toLocaleString()}`;

function Reveal({children, delay=0, y=36, className=''}:{children:React.ReactNode; delay?:number; y?:number; className?:string}){
  return <motion.div initial={{opacity:0, y}} whileInView={{opacity:1,y:0}} viewport={{once:true, margin:'-60px'}} transition={{duration:0.9, delay, ease:[0.22,1,0.36,1]}} className={className}>{children}</motion.div>;
}

function CartToast({message, cartLabel, onOpenCart, inDrawer=false}:{message:string; cartLabel:string; onOpenCart:()=>void; inDrawer?:boolean}){
  return <motion.div initial={{opacity:0,y:24}} animate={{opacity:1,y:0}} exit={{opacity:0,y:16}} role="status" className={`${inDrawer?'shrink-0 self-center mx-4 mb-4 max-w-[calc(100%-2rem)]':'fixed bottom-6 left-1/2 -translate-x-1/2 z-[95] max-w-[92vw]'} bg-[#1C1611] text-white ps-4 pe-6 py-3.5 rounded-full shadow-2xl flex items-center gap-3 text-sm w-max`}><span className="w-7 h-7 rounded-full bg-[#C6A15B] grid place-items-center shrink-0"><Check size={15}/></span><span className="min-w-0">{message}</span><button onClick={onOpenCart} className="text-[#E9D9B8] font-semibold shrink-0 underline underline-offset-2">{cartLabel}</button></motion.div>;
}

export function RatingStars({rating}:{rating:number}){
  return <span className="flex gap-0.5">{[1,2,3,4,5].map(s=><Star key={s} size={15} className={s<=rating?'fill-[#C6A15B] text-[#C6A15B]':'fill-none text-[#C6A15B]'}/>)}</span>;
}

export function QuizUnavailable({message, retryLabel, onRetry}:{message:string; retryLabel:string; onRetry:()=>void}){
  return <div><p role="status">{message}</p><button onClick={onRetry} className="mt-6 px-5 py-3 rounded-full border border-black/20 text-sm hover:border-[#B9975B]">{retryLabel}</button></div>;
}

export default function App(){
  const [lang, setLang] = useState<Lang>('en');
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const ar = lang === 'ar';
  const t = (k:string) => T[k]?.[lang] || k;
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [quick, setQuick] = useState<DemoViewProduct|null>(null);
  const [catalog, setCatalog] = useState<CatalogLoadState<readonly DemoViewProduct[]>>({ status: 'loading' });
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [quickSize, setQuickSize] = useState<'50'|'100'>('100');
  const [wish, setWish] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [layer, setLayer] = useState<'top'|'heart'|'base'>('heart');
  const [toast, setToast] = useState('');
  const [menu, setMenu] = useState(false);
  const [testi, setTesti] = useState(0);
  const [quizStep, setQuizStep] = useState(0); const [quizAns, setQuizAns] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    async function loadCatalog() {
      try {
        const [products, categoryResult] = await Promise.all([catalogSource.getProducts(), catalogSource.getCategories()]);
        if (!active) return;
        if (products.status === 'error' || categoryResult.status === 'error') {
          setCatalog({ status: 'error', issues: ['Catalogue de démonstration invalide ou indisponible'] });
          return;
        }
        setCategories(categoryResult.status === 'ready' ? categoryResult.data : []);
        setCatalog(products.status === 'ready' ? toDemoView(products.data) : { status: 'empty' });
      } catch {
        if (active) setCatalog({ status: 'error', issues: ['Catalogue de démonstration indisponible'] });
      }
    }
    void loadCatalog();
    return () => { active = false; };
  }, []);
  useEffect(()=>{ document.documentElement.lang = ar ? 'ar' : 'en'; document.documentElement.dir = ar ? 'rtl' : 'ltr'; },[ar]);
  useLayoutEffect(()=>{ document.documentElement.dataset.theme = theme; },[theme]);
  useEffect(()=>{ const id=setInterval(()=>setTesti(i=>(i+1)%TESTIMONIALS.length),5200); return ()=>clearInterval(id); },[]);
  useEffect(()=>{ if(!toast) return; const id=setTimeout(()=>setToast(''),2800); return ()=>clearTimeout(id); },[toast]);

  const PRODUCTS = catalog.status === 'ready' ? catalog.data : [];
  const cartCount = cart.reduce((s,c)=>s+c.qty,0);
  const subtotal = cart.reduce((s,c)=>{ const p=PRODUCTS.find(x=>x.id===c.id); return s+(p?priceFor(p,c.size)*c.qty:0); },0);

  const toggleTheme=()=>{ const next = theme === 'dark' ? 'light' : 'dark'; setTheme(next); saveTheme(next); };
  const showToast=(msg:string)=>setToast(msg);
  const addToCart=(id:string,size:'50'|'100'='100')=>{
    const product = PRODUCTS.find(item => item.id === id);
    if (!product) return;
    setCart(prev=>{ const ex=prev.find(c=>c.id===id&&c.size===size); if(ex) return prev.map(c=>c.id===id&&c.size===size?{...c,qty:c.qty+1}:c); return [...prev,{id,size,qty:1}]; });
    const p=PRODUCTS.find(x=>x.id===id); showToast(ar?`أُضيف ${p?.name.ar} إلى السلة`:`${p?.name.en} added to your cart`);
  };
  const toggleWish=(id:string)=>{ setWish(prev=>{ const n=new Set(prev); if(n.has(id)) n.delete(id); else n.add(id); return n; }); };
  const openQuick=(product:DemoViewProduct)=>{ setQuickSize('100'); setQuick(product); };

  const filtered = filterDemoProducts(PRODUCTS, filter, search);

  // Cinematic scroll refs
  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress: heroProg } = useScroll({target:heroRef, offset:['start start','end start']});
  const heroBgY = useTransform(heroProg,[0,1],[0,140]); const heroBgScale = useTransform(heroProg,[0,1],[1,1.18]); const heroTextY = useTransform(heroProg,[0,1],[0,-90]); const heroFade = useTransform(heroProg,[0,0.8],[1,0]);
  const horizRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [horizRange, setHorizRange] = useState(0);
  const { scrollYProgress: horizProg } = useScroll({target:horizRef, offset:['start start','end end']});
  // Always translate leftwards (the section is dir="ltr") by the exact measured
  // track width, so the whole strip is traversed on every screen — no dead,
  // empty zone at the end of the scroll, in either language.
  const horizX = useTransform(horizProg, (v) => -v * horizRange);
  const horizBar = useTransform(horizProg,[0,1],[0.08,1]);
  useLayoutEffect(() => {
    const measure = () => {
      const el = trackRef.current;
      if (!el) return;
      setHorizRange(Math.max(0, el.scrollWidth - window.innerWidth));
    };
    measure();
    const t1 = setTimeout(measure, 400);
    const t2 = setTimeout(measure, 1200);
    window.addEventListener('resize', measure);
    if (document.fonts?.ready) document.fonts.ready.then(measure).catch(()=>{});
    return () => { window.removeEventListener('resize', measure); clearTimeout(t1); clearTimeout(t2); };
  }, [ar]);
  const storyRef = useRef<HTMLElement>(null);
  const { scrollYProgress: storyProg } = useScroll({target:storyRef, offset:['start end','end start']});
  const storyY1 = useTransform(storyProg,[0,1],[-40,60]); const storyY2 = useTransform(storyProg,[0,1],[70,-50]); const storyImgScale = useTransform(storyProg,[0,1],[1.15,1]);
  const { scrollYProgress: globalProg } = useScroll(); const progScale = useSpring(globalProg,{stiffness:120,damping:28});

  const layerContent = { top:{title:t('topNotes'), desc:t('topDesc'), items: ar?['برغموت كلابريا','نيرولي','زعفران','ملح البحر']:['Calabrian Bergamot','Neroli','Saffron','Sea Salt'], time: ar?'٠–١٥ دقيقة':'0–15 min', img:'/images/product-3.jpg'}, heart:{title:t('heartNotes'), desc:t('heartDesc'), items: ar?['ياسمين الميناء','ورد طائفي','عود كمبودي','توت التونكا']:['Al-Mina Jasmine','Taif Rose','Cambodian Oud','Tonka Bean'], time: ar?'١٥ دقيقة – ٤ ساعات':'15 min – 4 hrs', img:'/images/notes-jasmine.jpg'}, base:{title:t('baseNotes'), desc:t('baseDesc'), items: ar?['عنبر ذهبي','مسك أبيض','خشب الصندل','فانيليا بوربون']:['Golden Amber','White Musk','Sandalwood','Vanilla Bourbon'], time: ar?'٤ – ١٢ ساعة':'4 – 12 hrs', img:'/images/collection-oud.jpg'} };

  const quizResultId = (()=>{ const c={a:0,b:0,c:0}; quizAns.forEach(a=>{ if(a==='a')c.a++; if(a==='b')c.b++; if(a==='c')c.c++; }); if(c.a>=c.b&&c.a>=c.c) return 4; if(c.b>=c.c) return 2; return 1; })();
  const quizProduct = PRODUCTS.find(p=>p.id===String(quizResultId));
  const answerQuiz=(v:string)=>{ const next=[...quizAns,v]; setQuizAns(next); setQuizStep(s=>s+1); };
  const restartQuiz=()=>{setQuizStep(0);setQuizAns([]);};

  const navLinks=[{href:'#collections',label:t('navCollections')},{href:'#boutique',label:t('navShop')},{href:'#atelier',label:t('navAtelier')},{href:'#maison',label:t('navMaison')},{href:'#visit',label:t('navVisit')}];
  const cats=['all', ...categories.map(category => category.id)];
  const Arrow = ar ? ArrowLeft : ArrowRight;

  return (
    <div className="theme-page min-h-screen bg-[#FBF7F0] text-[#1C1611] overflow-x-clip" data-theme={theme} dir={ar?'rtl':'ltr'}>
      <motion.div style={{scaleX:progScale}} className="fixed top-0 inset-x-0 h-[3px] bg-[#C6A15B] origin-left rtl:origin-right z-[80]" />

      {/* Announcement */}
      <div className="bg-[#1C1611] text-[#E9D9B8] text-[11px] md:text-xs tracking-[0.22em] uppercase text-center py-2.5 px-4 relative z-40">
        <span>{ar?'عرض توضيحي — المحتوى والأسعار غير مؤكدة والطلب غير متاح حالياً':'Demonstration only — content and prices unverified; ordering unavailable'}</span>
      </div>

      {/* Nav */}
      <header className="theme-surface theme-header sticky top-0 z-[70] backdrop-blur-xl bg-[#FBF7F0]/85 border-b border-[#1C1611]/10">
        <div className="max-w-7xl mx-auto px-2 sm:px-4 md:px-8 h-[68px] flex items-center justify-between gap-1 sm:gap-3">
          <button className="xl:hidden p-2 shrink-0" onClick={()=>setMenu(!menu)} aria-label="menu">{menu?<X size={22}/>:<Menu size={22}/>}</button>
          <nav className="hidden xl:flex items-center gap-3 2xl:gap-7 text-[13px] tracking-[0.14em] uppercase font-medium flex-1 whitespace-nowrap">
            {navLinks.slice(0,3).map(l=><a key={l.href} href={l.href} className="hover:text-[#B9975B] transition-colors">{l.label}</a>)}
          </nav>
          <a href="#top" className="text-center min-w-0 flex-1 sm:flex-none sm:shrink-0">
            <div dir="ltr" className="font-display text-[clamp(0.6875rem,3.5vw,1rem)] sm:text-[22px] md:text-[26px] xl:text-[22px] 2xl:text-[26px] leading-none tracking-[0.08em] sm:tracking-[0.18em] xl:tracking-[0.1em] 2xl:tracking-[0.18em] font-semibold"><span className="whitespace-nowrap">LA DOLCE</span>{' '}<span className="block sm:inline italic text-[#B9975B]">MAISON</span></div>
            <div className="text-[7px] max-sm:text-[5px] max-sm:tracking-normal max-sm:whitespace-nowrap leading-tight tracking-[0.04em] sm:text-[9px] sm:tracking-[0.42em] uppercase text-[#B9975B] mt-1">{t('tagline')}</div>
          </a>
          <div className="flex items-center gap-0 sm:gap-1 md:gap-3 flex-none sm:flex-1 justify-end">
            <nav className="hidden xl:flex items-center gap-3 2xl:gap-7 text-[13px] tracking-[0.14em] uppercase font-medium me-1 2xl:me-3 whitespace-nowrap">
              {navLinks.slice(3).map(l=><a key={l.href} href={l.href} className="hover:text-[#B9975B] transition-colors">{l.label}</a>)}
            </nav>
            <button onClick={()=>setLang(ar?'en':'ar')} className="flex items-center gap-1.5 max-sm:gap-1 border border-[#1C1611]/20 hover:border-[#B9975B] rounded-full px-2 max-sm:px-1 sm:px-3 py-1.5 text-xs max-sm:text-[10px] font-semibold transition-colors shrink-0" aria-label="Language">
              <Globe size={14} className="text-[#B9975B]"/> {ar?'EN':'عربي'}
            </button>
            <button type="button" onClick={toggleTheme} aria-label={ar?'تبديل المظهر الداكن':'Toggle dark theme'} aria-pressed={theme==='dark'} title={theme==='dark' ? (ar?'المظهر الفاتح':'Light theme') : (ar?'المظهر الداكن':'Dark theme')} className="theme-toggle w-9 h-10 grid place-items-center shrink-0 rounded-full hover:text-[#B9975B] transition-colors">{theme==='dark'?<Sun size={19}/>:<Moon size={19}/>}</button>
            <button className="relative p-2 max-sm:w-10 max-sm:h-10 max-sm:grid max-sm:place-items-center shrink-0 hover:text-[#B9975B]" aria-label="wishlist" onClick={()=>showToast(ar?`لديكم ${wish.size} عطر في المفضلة`:`${wish.size} scent(s) in your wishlist`)}><Heart size={20} className={wish.size?'fill-[#B9975B] text-[#B9975B]':''}/>{wish.size>0&&<span className="absolute top-0 end-0 bg-[#B9975B] text-white text-[10px] w-4 h-4 rounded-full grid place-items-center">{wish.size}</span>}</button>
            <button className="relative p-2 max-sm:w-10 max-sm:h-10 max-sm:grid max-sm:place-items-center shrink-0 hover:text-[#B9975B]" aria-label="cart" onClick={()=>setCartOpen(true)}><ShoppingBag size={20}/>{cartCount>0&&<span className="absolute top-0 end-0 bg-[#1C1611] text-white text-[10px] w-4 h-4 rounded-full grid place-items-center">{cartCount}</span>}</button>
          </div>
        </div>
        <AnimatePresence>{menu&&<motion.nav initial={{height:0,opacity:0}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}} className="xl:hidden overflow-hidden border-t border-black/10"><div className="px-6 py-4 flex flex-col gap-3 uppercase tracking-widest text-sm">{navLinks.map(l=><a key={l.href} href={l.href} onClick={()=>setMenu(false)}>{l.label}</a>)}</div></motion.nav>}</AnimatePresence>
      </header>

      {/* HERO — cinematic parallax */}
      <section id="top" ref={heroRef} className="relative min-h-[100svh] overflow-hidden grain bg-[#2A0E14] text-white">
        <motion.div style={{y:heroBgY, scale:heroBgScale}} className="absolute inset-x-0 -top-[15%] -bottom-[15%]">
          <img src="/images/hero-door.jpg" alt="La Dolce Maison perfume" width={1024} height={1536} loading="eager" fetchPriority="high" className="theme-hero-image w-full h-full object-cover object-[72%_center]"/>
          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/10 to-[#2A0E14]/85"/>
          <div className="absolute inset-0 bg-gradient-to-r from-black/55 via-black/10 to-transparent rtl:bg-gradient-to-l"/>
        </motion.div>
        <motion.div style={{y:heroTextY, opacity:heroFade}} className="relative z-10 max-w-7xl mx-auto px-5 md:px-10 pt-[12vh] pb-24 flex flex-col items-start">
          <motion.div initial={{opacity:0,y:20}} animate={{opacity:1,y:0}} transition={{delay:0.2,duration:0.8}} className="flex items-center gap-3 text-[#E9D9B8] text-[11px] md:text-xs tracking-[0.38em] uppercase">
            <span className="w-10 h-px bg-[#C6A15B]"/> {t('heroKicker')}
          </motion.div>
          <h1 className={`font-display mt-6 ${ar ? 'self-center text-center leading-[1.45] text-[16vw] sm:text-[13vw] lg:text-[132px]' : 'leading-[0.9] text-[19vw] sm:text-[15vw] lg:text-[150px]'}`}>
            <span className="block overflow-hidden"><motion.span initial={{y:'115%'}} animate={{y:0}} transition={{delay:0.35,duration:1,ease:[0.22,1,0.36,1]}} className={`block ${ar ? 'pt-[0.14em] pb-[0.3em]' : ''}`}>{t('heroTitle1')}</motion.span></span>
            <span className="block overflow-hidden"><motion.span initial={{y:'115%'}} animate={{y:0}} transition={{delay:0.5,duration:1,ease:[0.22,1,0.36,1]}} className={`block italic text-shimmer ${ar ? 'pt-[0.12em] pb-[0.34em]' : 'pb-2'}`}>{t('heroTitle2')}</motion.span></span>
          </h1>
          <motion.p initial={{opacity:0,y:24}} animate={{opacity:1,y:0}} transition={{delay:0.85,duration:0.9}} className="mt-5 max-w-xl text-base md:text-xl text-white/85 font-light leading-relaxed">{t('heroSub')}</motion.p>
          <motion.div initial={{opacity:0,y:24}} animate={{opacity:1,y:0}} transition={{delay:1.05,duration:0.9}} className="mt-9 flex flex-wrap gap-4">
            <a href="#boutique" className="group inline-flex items-center gap-3 bg-[#C6A15B] hover:bg-[#E9D9B8] hover:text-black text-white px-7 py-3.5 rounded-full text-sm tracking-[0.14em] uppercase font-semibold transition-all shadow-2xl shadow-black/40">{t('heroCta')} <Arrow size={17} className="group-hover:translate-x-1 rtl:group-hover:-translate-x-1 transition-transform"/></a>
            <a href="#maison" className="inline-flex items-center gap-3 border border-white/50 hover:bg-white/10 backdrop-blur px-7 py-3.5 rounded-full text-sm tracking-[0.14em] uppercase">{t('heroCta2')}</a>
          </motion.div>
          <motion.div initial={{opacity:0}} animate={{opacity:1}} transition={{delay:1.4}} className="mt-14 flex flex-wrap gap-x-10 gap-y-4 text-sm">
            {[ [ar?'٢٢٪':'22%', ar?'تركيز عطر':'Parfum concentration'], [ar?'٦ أسابيع':'6 weeks', ar?'تعتيق يدوي':'Hand maceration'], [ar?'٤٨':'48', ar?'خلاصة طبيعية':'Natural essences'] ].map(([v,l])=><div key={l}><div className="font-display text-3xl text-[#E9D9B8]">{v}</div><div className="text-white/60 tracking-wider uppercase text-[11px] mt-1">{l}</div></div>)}
          </motion.div>
        </motion.div>
        {/* floating bottle card */}
        {PRODUCTS[0] && <motion.button onClick={()=>openQuick(PRODUCTS[0])} initial={{opacity:0,x:60}} animate={{opacity:1,x:0}} transition={{delay:1.2,duration:1}} className="hidden md:flex absolute bottom-24 end-10 z-10 items-center gap-4 bg-white/10 hover:bg-white/20 backdrop-blur-xl border border-white/25 rounded-2xl p-3 pe-5 text-start shadow-2xl">
          <img src="/images/collection-oud.jpg" className="w-16 h-20 object-cover rounded-xl" alt="Oud Impérial"/>
          <span><span className="block text-[10px] tracking-[0.3em] uppercase text-[#E9D9B8]">{ar?'الأكثر مبيعاً':'Bestseller'}</span><span className="font-display text-xl block mt-1">{PRODUCTS[0].name[lang]}</span><span className="text-[#E9D9B8] text-sm">{fmt(PRODUCTS[0].price)} · 100ml</span></span>
          <span className="w-9 h-9 rounded-full bg-[#C6A15B] grid place-items-center shrink-0"><Play size={14} className="fill-white"/></span>
        </motion.button>}
        <motion.a href="#collections" style={{opacity:heroFade}} className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2 text-[11px] tracking-[0.3em] uppercase text-white/70">
          {t('scroll')} <motion.span animate={{y:[0,8,0]}} transition={{repeat:Infinity,duration:1.8}}><ChevronDown size={18}/></motion.span>
        </motion.a>
      </section>

      {/* Marquee */}
      <div className="bg-[#C6A15B] text-[#1C1611] py-3.5 overflow-hidden border-y border-black/10" dir="ltr">
        <div className="flex whitespace-nowrap animate-marquee w-max">{[0,1].map(n=><div key={n} className="flex items-center gap-8 px-4 font-display text-lg md:text-xl tracking-[0.2em]">{['OUD IMPÉRIAL','JASMINE DE TRIPOLI','AMBRE DE MINUIT','BRUME MARINE','MUSC BLANC DOLCE','ROSE DE DAMAS','✦'].map((w,i)=><span key={i} className="flex items-center gap-8">{w}<Sparkles size={15}/></span>)}</div>)}</div>
      </div>

      {/* COLLECTIONS — horizontal cinematic scroll */}
      <section id="collections" ref={horizRef} style={{height:`calc(100svh + ${horizRange}px)`}} className="relative bg-[#1C1611] text-[#FBF7F0]" dir="ltr">
        <div className="sticky top-0 h-svh overflow-hidden flex flex-col justify-center">
          <div dir={ar?'rtl':'ltr'} className="max-w-7xl mx-auto w-full px-5 md:px-10 pt-6 md:pt-10 flex flex-wrap items-end justify-between gap-3 md:gap-4">
            <div dir={ar?'rtl':'ltr'}><p className="text-[#C6A15B] tracking-[0.35em] text-xs uppercase">{t('collectionsKicker')}</p><h2 className="font-display text-3xl sm:text-4xl md:text-5xl mt-2 md:mt-3">{t('collectionsTitle')}</h2></div>
            <p className="max-w-sm text-white/60 text-sm leading-relaxed hidden sm:block" dir={ar?'rtl':'ltr'}>{t('collectionsSub')}</p>
          </div>
          <motion.div ref={trackRef} style={{x:horizX}} className="flex gap-5 md:gap-8 px-5 md:px-10 mt-5 md:mt-7 items-stretch will-change-transform">
            <div className="w-[78vw] sm:w-[52vw] lg:w-[34vw] shrink-0 flex flex-col justify-center pe-2" dir={ar?'rtl':'ltr'}>
              <p className="font-display italic text-2xl text-[#E9D9B8] leading-snug">{ar?'«العطر هو الذاكرة التي نختار أن نحملها.»':'“Perfume is the memory we choose to carry.”'}</p>
              <p className="text-xs tracking-[0.3em] uppercase text-white/40 mt-5">{ar?'مرّر للأسفل — تُفتح المجموعات كفصل سينمائي':'Keep scrolling — the collections unfold like a film'}</p>
              <div className="h-px bg-white/15 mt-8 relative overflow-hidden"><motion.div style={{scaleX:horizBar}} className="absolute inset-0 bg-[#C6A15B] origin-left"/></div>
            </div>
            {COLLECTIONS.map((c,i)=>(
              <button key={c.id} onClick={()=>{setFilter(c.id); document.getElementById('boutique')?.scrollIntoView({behavior:'smooth'});}} className="group relative w-[78vw] sm:w-[52vw] lg:w-[34vw] h-[38vh] sm:h-[44vh] lg:h-[50vh] shrink-0 rounded-[28px] overflow-hidden text-start shadow-2xl">
                <img src={c.img} alt={c[lang==='en'?'en':'ar']} className="absolute inset-0 w-full h-full object-cover group-hover:scale-110 transition-transform duration-[1400ms]"/>
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent"/>
                <span className="absolute top-5 start-5 font-display italic text-5xl text-white/35">0{i+1}</span>
                <span className="absolute top-5 end-5 bg-white/15 backdrop-blur border border-white/25 rounded-full px-3 py-1 text-[11px] tracking-widest" dir={ar?'rtl':'ltr'}>{ar?'اكتشفوا ←':'Explore →'}</span>
                <span className="absolute bottom-0 inset-x-0 p-6 md:p-7" dir={ar?'rtl':'ltr'}>
                  <span className="block text-[11px] tracking-[0.3em] uppercase text-[#E9D9B8]">{c[lang==='en'?'enSub':'arSub']}</span>
                  <span className="font-display text-3xl md:text-4xl block mt-2">{c[lang]}</span>
                  <span className="block text-white/70 text-sm mt-2 leading-relaxed">{c[lang==='en'?'descEn':'descAr']}</span>
                </span>
              </button>
            ))}
            <div className="w-[70vw] sm:w-[40vw] shrink-0 grid place-items-center" dir={ar?'rtl':'ltr'}>
              <a href="#boutique" className="inline-flex items-center gap-3 bg-[#C6A15B] text-black px-7 py-4 rounded-full font-semibold tracking-widest uppercase text-sm hover:bg-[#E9D9B8] transition-colors">{t('heroCta')} <Arrow size={17}/></a>
            </div>
          </motion.div>
        </div>
      </section>

      {/* SHOP */}
      <section id="boutique" className="theme-surface max-w-7xl mx-auto px-5 md:px-10 py-24 md:py-32">
        <Reveal><p className="text-[#B9975B] tracking-[0.35em] text-xs uppercase text-center">{t('shopKicker')}</p><h2 className="font-display text-5xl md:text-7xl text-center mt-4">{t('shopTitle')}</h2><p className="text-center text-black/60 max-w-2xl mx-auto mt-5 leading-relaxed">{t('shopSub')}</p></Reveal>
        <div className="mt-12 flex flex-col md:flex-row md:items-center gap-4 justify-between">
          <div className="flex flex-wrap gap-2 justify-center">
            {cats.map(c=><button key={c} onClick={()=>setFilter(c)} className={`px-4 py-2 rounded-full text-sm tracking-wide border transition-all ${filter===c?'bg-[#1C1611] text-white border-[#1C1611]':'border-black/20 hover:border-[#B9975B] hover:text-[#B9975B] bg-white/50'}`}>{t(c)}</button>)}
          </div>
          <label className="relative md:w-72"><Search size={17} className="absolute start-4 top-1/2 -translate-y-1/2 text-black/40"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={t('searchPh')} className="w-full bg-white border border-black/15 rounded-full py-2.5 ps-11 pe-4 text-sm focus:border-[#B9975B]"/></label>
        </div>
        <motion.div layout className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6 mt-10">
          <AnimatePresence mode="popLayout">
          {filtered.map((p,i)=>(
            <motion.article layout key={p.id} initial={{opacity:0,y:30,scale:0.96}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,scale:0.9}} transition={{duration:0.55,delay:i*0.04}} className="group bg-white rounded-[24px] overflow-hidden border border-black/5 shadow-[0_10px_40px_rgba(28,22,17,0.06)] hover:shadow-[0_24px_60px_rgba(28,22,17,0.16)] hover:-translate-y-1.5 transition-all duration-500">
              <div className="relative aspect-[4/5] overflow-hidden cursor-pointer" onClick={()=>openQuick(p)}>
                <img src={p.img} alt={p.name[lang]} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-[1200ms]" loading="lazy"/>
                <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500"/>
                {p.badge&&<span className="absolute top-4 start-4 bg-[#C6A15B] text-white text-[11px] font-semibold tracking-wider uppercase px-3 py-1.5 rounded-full shadow-lg">{p.badge[lang]}</span>}
                {p.oldPrice&&<span className="absolute top-4 end-14 bg-white/90 text-[#9A5B43] text-[11px] font-bold px-2.5 py-1.5 rounded-full">-{Math.round((1-p.price/p.oldPrice)*100)}%</span>}
                <button onClick={e=>{e.stopPropagation();toggleWish(p.id);}} aria-label="wishlist" className="absolute top-3.5 end-3.5 w-9 h-9 rounded-full bg-white/90 backdrop-blur grid place-items-center shadow hover:scale-110 transition-transform"><Heart size={17} className={wish.has(p.id)?'fill-[#C0392B] text-[#C0392B]':'text-black/60'}/></button>
                <span className="absolute bottom-4 inset-x-4 translate-y-3 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-500 bg-white/95 backdrop-blur text-center text-xs tracking-[0.2em] uppercase font-semibold py-3 rounded-full">{t('quickView')}</span>
              </div>
              <div className="p-5">
                <div className="flex items-center justify-between text-[11px] tracking-[0.22em] uppercase text-[#B9975B]"><span>{t(p.cat)}</span><span className="flex items-center gap-1 text-black/50 normal-case tracking-normal"><Star size={12} className="fill-[#C6A15B] text-[#C6A15B]"/>{p.rating} ({p.reviews})</span></div>
                <h3 className="font-display text-2xl mt-2 leading-tight cursor-pointer hover:text-[#B9975B] transition-colors" onClick={()=>openQuick(p)}>{p.name[lang]}</h3>
                <p className="text-sm text-black/55 leading-relaxed mt-2 line-clamp-2 min-h-[42px]">{p.desc[lang]}</p>
                <div className="flex items-center gap-1 mt-3" aria-label="intensity">{[1,2,3,4,5].map(n=><span key={n} className={`h-1.5 rounded-full ${n<=p.intensity?'bg-[#C6A15B]':'bg-black/10'}`} style={{width: 14+n*3}}/>) }<span className="text-[11px] text-black/40 ms-2">{t('intensity')}</span></div>
                <div className="flex items-end justify-between mt-4">
                  <div><span className="font-display text-2xl font-semibold">{fmt(p.price)}</span>{p.oldPrice&&<span className="text-black/35 line-through text-sm ms-2">{fmt(p.oldPrice)}</span>}<span className="block text-[11px] text-black/40">100 ml</span></div>
                  <button onClick={()=>addToCart(p.id)} className="inline-flex items-center gap-2 bg-[#1C1611] hover:bg-[#C6A15B] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs tracking-wider uppercase font-semibold px-4 py-2.5 rounded-full transition-colors"><ShoppingBag size={14}/>{t('addCart')}</button>
                </div>
              </div>
            </motion.article>
          ))}
          </AnimatePresence>
        </motion.div>
        {catalog.status === 'loading' && <p className="text-center text-black/50 py-16" role="status">{ar?'جارٍ تحميل الكتالوج التجريبي':'Loading the demonstration catalogue'}</p>}
        {catalog.status === 'error' && <p className="text-center text-black/50 py-16" role="alert">{ar?'الكتالوج التجريبي غير متاح':'The demonstration catalogue is unavailable'}</p>}
        {(catalog.status === 'empty' || (catalog.status === 'ready' && filtered.length === 0)) && <p className="text-center text-black/50 py-16">{t('noResults')} <button className="text-[#B9975B] underline" onClick={()=>{setSearch('');setFilter('all');}}>{t('all')}</button></p>}
      </section>

      {/* ATELIER — olfactory pyramid */}
      <section id="atelier" className="bg-[#17110C] text-white py-24 md:py-32 relative overflow-hidden grain">
        <div className="absolute -top-32 -end-32 w-[480px] h-[480px] rounded-full bg-[#C6A15B]/15 blur-3xl"/>
        <div className="max-w-7xl mx-auto px-5 md:px-10 relative">
          <Reveal><p className="text-[#C6A15B] tracking-[0.35em] text-xs uppercase">{t('atelierKicker')}</p><h2 className="font-display text-5xl md:text-7xl mt-4 max-w-3xl">{t('atelierTitle')}</h2><p className="text-white/60 max-w-xl mt-5 leading-relaxed">{t('atelierSub')}</p></Reveal>
          <div className="grid lg:grid-cols-2 gap-10 mt-14 items-stretch">
            <div className="flex flex-col gap-4 justify-center">
              {(['top','heart','base'] as const).map((l,idx)=>{
                const widths=['62%','80%','100%']; const active=layer===l;
                return <button key={l} onClick={()=>setLayer(l)} className="text-start group" style={{width:widths[idx]}}>
                  <motion.div animate={{scale:active?1.02:1}} className={`rounded-2xl border px-6 py-5 transition-all duration-500 ${active?'bg-[#C6A15B] text-black border-[#C6A15B] shadow-2xl shadow-[#C6A15B]/25':'bg-white/5 border-white/15 hover:bg-white/10 text-white'}`}>
                    <span className="flex justify-between items-center"><span className="font-display text-2xl md:text-3xl">{layerContent[l].title}</span><span className={`text-xs px-3 py-1 rounded-full ${active?'bg-black/15':'bg-white/10'}`}>{layerContent[l].time}</span></span>
                    <span className={`block text-sm mt-1 ${active?'text-black/70':'text-white/50'}`}>{layerContent[l].items.join(' · ')}</span>
                  </motion.div>
                </button>;
              })}
              <div className="flex gap-3 mt-4 text-xs text-white/50"><span className="inline-flex items-center gap-2"><FlaskConical size={15} className="text-[#C6A15B]"/>{ar?'تُعتّق ٦ أسابيع في النحاس':'Macerated 6 weeks in copper'}</span><span className="inline-flex items-center gap-2"><Leaf size={15} className="text-[#C6A15B]"/>{ar?'خلاصات طبيعية ٩٨٪':'98% natural essences'}</span></div>
            </div>
            <div className="relative rounded-[28px] overflow-hidden min-h-[380px]">
              <AnimatePresence mode="wait"><motion.img key={layer} src={layerContent[layer].img} alt={layerContent[layer].title} initial={{opacity:0,scale:1.12}} animate={{opacity:1,scale:1}} exit={{opacity:0}} transition={{duration:0.9}} className="absolute inset-0 w-full h-full object-cover"/></AnimatePresence>
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent"/>
              <AnimatePresence mode="wait"><motion.div key={layer} initial={{opacity:0,y:24}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-12}} transition={{duration:0.5}} className="absolute bottom-0 p-7">
                <h3 className="font-display text-3xl">{layerContent[layer].title}</h3><p className="text-white/75 leading-relaxed mt-2 max-w-md">{layerContent[layer].desc}</p>
                <div className="flex flex-wrap gap-2 mt-4">{layerContent[layer].items.map(it=><span key={it} className="bg-white/15 backdrop-blur border border-white/20 px-3 py-1.5 rounded-full text-xs">{it}</span>)}</div>
              </motion.div></AnimatePresence>
            </div>
          </div>
        </div>
      </section>

      {/* MAISON — parallax story */}
      <section id="maison" ref={storyRef} className="theme-surface max-w-7xl mx-auto px-5 md:px-10 py-24 md:py-36 overflow-hidden">
        <div className="grid lg:grid-cols-2 gap-14 items-center">
          <div className="relative h-[520px] hidden md:block">
            <motion.div style={{y:storyY1}} className="absolute start-0 top-0 w-[62%] h-[78%] rounded-[28px] overflow-hidden shadow-2xl"><motion.img style={{scale:storyImgScale}} src="/images/story-woman.jpg" alt="Maison" width={434} height={650} loading="lazy" className="w-full h-full object-cover"/></motion.div>
            <motion.div style={{y:storyY2}} className="absolute end-0 bottom-0 w-[52%] h-[58%] rounded-[28px] overflow-hidden shadow-2xl border-[6px] border-[#FBF7F0]"><img src="/images/atelier.jpg" alt="Atelier" width={940} height={627} loading="lazy" className="w-full h-full object-cover"/></motion.div>
            <motion.div initial={{opacity:0,rotate:-6}} whileInView={{opacity:1,rotate:-4}} viewport={{once:true}} transition={{duration:0.8}} className="absolute -bottom-2 start-6 bg-[#C6A15B] text-black px-5 py-4 rounded-2xl shadow-xl"><div className="font-display text-2xl leading-none">{ar?'منذ ٢٠١٦':'Since 2016'}</div><div className="text-xs tracking-widest uppercase mt-1">{ar?'طرابلس القديمة':'Old Tripoli'}</div></motion.div>
          </div>
          <div>
            <Reveal><p className="text-[#B9975B] tracking-[0.35em] text-xs uppercase">{t('maisonKicker')}</p><h2 className="font-display text-5xl md:text-6xl mt-4 leading-[1.02]">{t('maisonTitle')}</h2></Reveal>
            <Reveal delay={0.1}><img src="/images/story-woman.jpg" alt="" width={434} height={650} loading="lazy" className="md:hidden w-full h-72 object-cover rounded-[24px] mt-8"/></Reveal>
            <Reveal delay={0.12}><p className="text-black/65 leading-loose mt-7 text-[17px]">{t('maisonP1')}</p><p className="text-black/65 leading-loose mt-4 text-[17px]">{t('maisonP2')}</p></Reveal>
            <div className="grid grid-cols-3 gap-4 mt-10">
              {[['01',ar?'الياسمين عند الفجر':'Dawn jasmine'],['02',ar?'نقع ستة أسابيع':'6-week soak'],['03',ar?'تعبئة يدوية':'Hand-filled']].map(([n,l],i)=><Reveal key={n} delay={i*0.08}><div className="border-t-2 border-[#C6A15B] pt-3"><div className="font-display text-2xl text-[#B9975B]">{n}</div><div className="text-sm text-black/60 mt-1">{l}</div></div></Reveal>)}
            </div>
          </div>
        </div>
      </section>

      {/* QUIZ */}
      <section className="theme-surface theme-quiz bg-gradient-to-b from-[#EFE6D6] to-[#FBF7F0] py-24">
        <div className="max-w-3xl mx-auto px-5 text-center">
          <Reveal><p className="text-[#B9975B] tracking-[0.35em] text-xs uppercase">{t('quizKicker')}</p><h2 className="font-display text-5xl md:text-6xl mt-4">{t('quizTitle')}</h2><p className="text-black/55 mt-4">{t('quizSub')}</p></Reveal>
          <div className="bg-white rounded-[28px] shadow-xl shadow-black/5 border border-black/5 p-7 md:p-10 mt-10 text-start relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-1.5 bg-black/5"><motion.div className="h-full bg-[#C6A15B]" animate={{width:`${Math.min(100,(quizStep/3)*100)}%`}} transition={{duration:0.5}}/></div>
            <AnimatePresence mode="wait">
              {quizStep<3 ? (
                <motion.div key={quizStep} initial={{opacity:0,x:ar?-30:30}} animate={{opacity:1,x:0}} exit={{opacity:0,x:ar?30:-30}} transition={{duration:0.45}}>
                  <p className="text-xs tracking-[0.3em] uppercase text-[#B9975B]">{ar?`سؤال ${quizStep+1} من ٣`:`Question ${quizStep+1} of 3`}</p>
                  <h3 className="font-display text-3xl mt-3">{t(`q${quizStep+1}`)}</h3>
                  <div className="grid gap-3 mt-6">
                    {[['a',t(`q${quizStep+1}a`)],['b',t(`q${quizStep+1}b`)],['c',t(`q${quizStep+1}c`)]].map(([v,label])=><button key={v} onClick={()=>answerQuiz(v)} className="group flex items-center justify-between border border-black/12 hover:border-[#C6A15B] hover:bg-[#FBF7F0] rounded-2xl px-5 py-4 text-start transition-all"><span className="font-medium">{label}</span><Arrow size={17} className="text-[#B9975B] group-hover:translate-x-1 rtl:group-hover:-translate-x-1 transition-transform"/></button>)}
                  </div>
                </motion.div>
              ) : quizProduct ? (
                <motion.div key="result" initial={{opacity:0,scale:0.96}} animate={{opacity:1,scale:1}} className="flex flex-col sm:flex-row gap-6 items-center">
                  <img src={quizProduct.img} alt={quizProduct.name[lang]} className="w-44 h-56 object-cover rounded-2xl shadow-lg"/>
                  <div className="text-start">
                    <p className="text-xs tracking-[0.3em] uppercase text-[#B9975B]">{t('quizResult')}</p>
                    <h3 className="font-display text-4xl mt-2">{quizProduct.name[lang]}</h3>
                    <p className="text-black/55 mt-2 leading-relaxed">{quizProduct.desc[lang]}</p>
                    <div className="flex flex-wrap gap-3 mt-6">
                      <button onClick={()=>{addToCart(quizProduct.id); setCartOpen(true);}} className="inline-flex items-center gap-2 bg-[#1C1611] hover:bg-[#C6A15B] disabled:opacity-50 disabled:cursor-not-allowed text-white px-5 py-3 rounded-full text-sm font-semibold transition-colors"><ShoppingBag size={16}/>{fmt(quizProduct.price)} — {t('addCart')}</button>
                      <button onClick={restartQuiz} className="px-5 py-3 rounded-full border border-black/20 text-sm hover:border-[#B9975B]">{t('quizAgain')}</button>
                    </div>
                  </div>
                </motion.div>
              ) : <QuizUnavailable message={ar?'النتيجة غير متاحة حالياً':'Result currently unavailable'} retryLabel={t('quizAgain')} onRetry={restartQuiz}/>}
            </AnimatePresence>
          </div>
        </div>
      </section>

      {/* Testimonials */}
      <section className="theme-surface max-w-4xl mx-auto px-5 py-20 text-center">
        <div className="flex justify-center gap-1">{[1,2,3,4,5].map(s=><Star key={s} size={18} className="fill-[#C6A15B] text-[#C6A15B]"/>)}</div>
        <div className="min-h-[190px] flex items-center justify-center mt-6">
          <AnimatePresence mode="wait"><motion.figure key={testi} initial={{opacity:0,y:20}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-16}} transition={{duration:0.6}}>
            <blockquote className="font-display text-3xl md:text-[38px] leading-snug italic">“{TESTIMONIALS[testi][lang]}”</blockquote>
            <figcaption className="mt-6 text-sm"><span className="font-semibold">{TESTIMONIALS[testi].name[lang]}</span><span className="text-black/45 block mt-1">{TESTIMONIALS[testi].meta[lang]}</span></figcaption>
          </motion.figure></AnimatePresence>
        </div>
        <div className="flex justify-center gap-2 mt-4">{TESTIMONIALS.map((_,i)=><button key={i} onClick={()=>setTesti(i)} aria-label={`testimonial ${i+1}`} className={`h-2 rounded-full transition-all ${i===testi?'w-8 bg-[#C6A15B]':'w-2 bg-black/20'}`}/>)}</div>
      </section>

      {/* VISIT */}
      <section id="visit" className="bg-[#1C1611] text-white py-24 md:py-32 relative overflow-hidden">
        <img src="/images/collection-floral.jpg" alt="" width={433} height={650} loading="lazy" className="absolute inset-0 w-full h-full object-cover opacity-20"/>
        <div className="absolute inset-0 bg-gradient-to-b from-[#1C1611] via-[#1C1611]/70 to-[#1C1611]"/>
        <div className="relative max-w-7xl mx-auto px-5 md:px-10 grid lg:grid-cols-2 gap-12">
          <Reveal><p className="text-[#C6A15B] tracking-[0.35em] text-xs uppercase">{t('visitKicker')}</p><h2 className="font-display text-5xl md:text-6xl mt-4">{t('visitTitle')}</h2>
            <div className="space-y-5 mt-9 text-white/80">
              <p className="flex gap-4"><MapPin className="text-[#C6A15B] shrink-0 mt-1"/><span>{ar?'طرابلس، ليبيا':'Tripoli, Libya'}</span></p>
              <p>{ar?'بيانات التواصل والعنوان وساعات العمل قيد التأكيد.':'Contact details, address and opening hours are awaiting confirmation.'}</p>
              <p>{ar?'الحجز غير متاح حالياً.':'Bookings are currently unavailable.'}</p>
            </div>
          </Reveal>
          <div className="grid sm:grid-cols-2 gap-4 content-start">
            {[{icon:Gift, en:'Gold Gift Wrapping', ar:'تغليف هدايا ذهبي', dEn:'Signature box, hand-tied ribbon & a scented card.', dAr:'علبة مميزة وشريط يدوي وبطاقة معطّرة.'},{icon:FlaskConical, en:'Engraving & Blending', ar:'نقش وخلط خاص', dEn:'Engrave your initials or blend a one-of-one scent.', dAr:'انقشوا أحرفكم أو اخلطوا عطراً وحيداً.'},{icon:Leaf, en:'Natural Essences', ar:'خلاصات طبيعية', dEn:'Jasmine, neroli & oud sourced around the Mediterranean.', dAr:'ياسمين ونيرولي وعود من حول المتوسط.'},{icon:Sparkles, en:'Private Tasting', ar:'تذوّق خاص', dEn:'An hour in the atelier with our master perfumer.', dAr:'ساعة في المشغل مع عطّارنا الرئيسي.'}].map((s,i)=><Reveal key={s.en} delay={i*0.08}><div className="bg-white/8 bg-white/[0.07] backdrop-blur border border-white/12 rounded-3xl p-6 hover:bg-white/12 hover:-translate-y-1 transition-all duration-500 h-full"><s.icon className="text-[#C6A15B]" size={26}/><h3 className="font-display text-2xl mt-4">{s[lang]}</h3><p className="text-white/60 text-sm leading-relaxed mt-2">{s[lang==='en'?'dEn':'dAr']}</p></div></Reveal>)}
          </div>
        </div>
      </section>

      {/* Newsletter */}
      <section className="theme-surface max-w-3xl mx-auto px-5 py-24 text-center">
        <Reveal><Sparkles className="mx-auto text-[#B9975B]" size={28}/><h2 className="font-display text-5xl mt-5">{t('newsletterTitle')}</h2><p className="text-black/55 mt-4 leading-relaxed">{t('newsletterSub')}</p></Reveal>
        <p className="mt-8 text-sm text-black/60">{ar?'الاشتراك غير متاح حالياً.':'Newsletter subscriptions are currently unavailable.'}</p>
      </section>

      {/* Footer */}
      <footer className="bg-[#17110C] text-white/70 pt-16 pb-8">
        <div className="max-w-7xl mx-auto px-5 md:px-10">
          <div className="flex flex-col md:flex-row justify-between gap-10 pb-12 border-b border-white/10">
            <div className="max-w-sm"><div className="font-display text-2xl tracking-[0.18em] text-white">LA DOLCE <span className="italic text-[#C6A15B]">MAISON</span></div><p className="text-sm leading-relaxed mt-4">{t('footerAbout')}</p><p className="font-display italic text-lg text-[#E9D9B8] mt-4">Tripoli · {ar?'ليبيا':'Libya'}</p></div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-10 text-sm">
              <div><h4 className="text-white tracking-widest uppercase text-xs mb-4">{t('navShop')}</h4><ul className="space-y-2.5">{cats.slice(1).map(c=><li key={c}><button onClick={()=>{setFilter(c);document.getElementById('boutique')?.scrollIntoView({behavior:'smooth'});}} className="hover:text-[#C6A15B]">{t(c)}</button></li>)}</ul></div>
              <div><h4 className="text-white tracking-widest uppercase text-xs mb-4">{ar?'الدار':'Maison'}</h4><ul className="space-y-2.5">{navLinks.map(l=><li key={l.href}><a href={l.href} className="hover:text-[#C6A15B]">{l.label}</a></li>)}</ul></div>
              <div><h4 className="text-white tracking-widest uppercase text-xs mb-4">{ar?'تواصل':'Contact'}</h4><p>{ar?'بيانات التواصل قيد التأكيد':'Contact details awaiting confirmation'}</p></div>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row justify-between gap-3 pt-7 text-xs text-white/40"><span>© 2026 La Dolce Maison — Tripoli. {ar?'كل الحقوق محفوظة.':'All rights reserved.'}</span><span>{ar?'صُنع بحب على ضفاف المتوسط':'Crafted with love on the Mediterranean shore'} ✦</span></div>
        </div>
      </footer>

      {/* Quick view modal */}
      <AnimatePresence>{quick&&(
        <motion.div initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm grid place-items-center p-4" onClick={()=>setQuick(null)}>
          <motion.div initial={{opacity:0,y:40,scale:0.96}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:30,scale:0.96}} transition={{duration:0.45,ease:[0.22,1,0.36,1]}} onClick={e=>e.stopPropagation()} className="theme-surface theme-panel bg-[#FBF7F0] w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-[28px] grid md:grid-cols-2 relative shadow-2xl">
            <button onClick={()=>setQuick(null)} className="absolute top-4 end-4 z-10 w-10 h-10 rounded-full bg-white shadow grid place-items-center hover:rotate-90 transition-transform" aria-label={t('close')}><X size={19}/></button>
            <div className="relative h-72 md:h-auto"><img src={quick.img} alt={quick.name[lang]} className="absolute inset-0 w-full h-full object-cover md:rounded-s-[28px]"/>{quick.badge&&<span className="absolute top-4 start-4 bg-[#C6A15B] text-white text-[11px] font-bold tracking-wider uppercase px-3 py-1.5 rounded-full">{quick.badge[lang]}</span>}</div>
            <div className="p-7 md:p-9">
              <p className="text-[#B9975B] tracking-[0.3em] uppercase text-[11px]">{t(quick.cat)} · La Dolce Maison</p>
              <h3 className="font-display text-4xl md:text-5xl mt-3 leading-tight">{quick.name[lang]}</h3>
              <div className="flex items-center gap-2 mt-3 text-sm text-black/50"><RatingStars rating={quick.rating}/>{quick.rating} · {quick.reviews} {ar?'تقييم':'reviews'}</div>
              <p className="text-black/60 leading-relaxed mt-4">{quick.desc[lang]}</p>
              <div className="bg-white rounded-2xl border border-black/8 p-4 mt-6 space-y-2.5 text-sm">
                {([['topNotes',quick.notes.top],['heartNotes',quick.notes.heart],['baseNotes',quick.notes.base]] as const).map(([k,v])=><div key={k} className="flex gap-3"><span className="w-24 shrink-0 text-[#B9975B] font-semibold">{t(k)}</span><span className="text-black/70">{v[lang]}</span></div>)}
              </div>
              <div className="flex items-center gap-3 mt-6"><span className="text-sm text-black/55">{t('intensity')}</span>{[1,2,3,4,5].map(n=><span key={n} className={`h-2 rounded-full ${n<=quick.intensity?'bg-[#C6A15B]':'bg-black/10'}`} style={{width:16+n*3}}/>)}</div>
              <p className="text-sm text-black/55 mt-6 mb-2.5">{ar?'الحجم':'Size'}</p>
              <div className="flex gap-3">
                {(['50','100'] as const).map(s=><button key={s} onClick={()=>setQuickSize(s)} className={`flex-1 border rounded-2xl py-3 transition-all disabled:opacity-50 disabled:cursor-not-allowed ${quickSize===s?'border-[#C6A15B] bg-white shadow-md ring-1 ring-[#C6A15B]':'border-black/15 bg-white/60 hover:border-[#C6A15B]'}`}><span className="block font-semibold">{s} ml</span><span className="block text-sm text-[#B9975B] mt-0.5">{fmt(priceFor(quick,s))}</span></button>)}
              </div>
              <div className="flex gap-3 mt-7">
                <button onClick={()=>{addToCart(quick.id,quickSize); setQuick(null); setCartOpen(true);}} className="flex-1 inline-flex justify-center items-center gap-2 bg-[#1C1611] hover:bg-[#C6A15B] disabled:opacity-50 disabled:cursor-not-allowed text-white py-4 rounded-full font-semibold tracking-wide transition-colors"><ShoppingBag size={18}/>{t('addCart')} · {fmt(priceFor(quick,quickSize))}</button>
                <button onClick={()=>toggleWish(quick.id)} className="w-[52px] rounded-full border border-black/20 grid place-items-center hover:border-[#C0392B]" aria-label="wishlist"><Heart size={20} className={wish.has(quick.id)?'fill-[#C0392B] text-[#C0392B]':''}/></button>
              </div>
              <p className="text-xs text-black/40 mt-4 flex items-center gap-2"><Gift size={14} className="text-[#B9975B]"/>{ar?'تغليف ذهبي مجاني · نقش الأسماء متاح في المتجر':'Free gold wrapping · Engraving available in boutique'}</p>
            </div>
          </motion.div>
        </motion.div>)}
      </AnimatePresence>

      {/* Cart drawer */}
      <AnimatePresence>{cartOpen&&(<>
        <motion.div initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-sm" onClick={()=>setCartOpen(false)}/>
        <motion.aside initial={{x: ar?-420:420}} animate={{x:0}} exit={{x: ar?-420:420}} transition={{type:'spring',stiffness:300,damping:32}} className="fixed top-0 bottom-0 z-[86] w-full max-w-[420px] overflow-y-auto overscroll-contain theme-surface theme-panel bg-[#FBF7F0] shadow-2xl flex flex-col" style={{insetInlineEnd:0}}>
          <div className="flex items-center justify-between p-6 border-b border-black/10"><h3 className="font-display text-3xl">{t('yourCart')} <span className="text-base text-[#B9975B]">({cartCount})</span></h3><button onClick={()=>setCartOpen(false)} className="w-9 h-9 rounded-full border border-black/15 grid place-items-center hover:rotate-90 transition-transform" aria-label={t('close')}><X size={18}/></button></div>
          {cart.length===0 ? <div className="flex-1 grid place-items-center p-8 text-center"><div><ShoppingBag size={44} className="mx-auto text-black/25"/><p className="text-black/50 mt-4">{t('emptyCart')}</p><a href="#boutique" onClick={()=>setCartOpen(false)} className="inline-block mt-6 bg-[#C6A15B] text-white px-6 py-3 rounded-full text-sm font-semibold">{t('heroCta')}</a></div></div>
          : <>
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              <AnimatePresence>{cart.map(item=>{ const p=PRODUCTS.find(x=>x.id===item.id)!; const key=`${item.id}-${item.size}`; return (
                <motion.div key={key} layout initial={{opacity:0,y:14}} animate={{opacity:1,y:0}} exit={{opacity:0,x:ar?-60:60}} className="flex gap-4 bg-white rounded-2xl p-3 border border-black/5 shadow-sm">
                  <img src={p.img} alt={p.name[lang]} className="w-20 h-24 object-cover rounded-xl"/>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between gap-2"><h4 className="font-display text-xl leading-tight truncate">{p.name[lang]}</h4><button onClick={()=>setCart(prev=>prev.filter(c=>!(c.id===item.id&&c.size===item.size)))} className="text-black/35 hover:text-red-600 shrink-0" aria-label="remove"><Trash2 size={16}/></button></div>
                    <p className="text-xs text-black/45 mt-1">{item.size} ml · {fmt(priceFor(p,item.size))}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                      <div className="inline-flex items-center border border-black/15 rounded-full"><button className="w-8 h-8 grid place-items-center" onClick={()=>setCart(prev=>prev.map(c=>c.id===item.id&&c.size===item.size?{...c,qty:Math.max(1,c.qty-1)}:c))}><Minus size={14}/></button><span className="w-7 text-center text-sm font-semibold">{item.qty}</span><button className="w-8 h-8 grid place-items-center" onClick={()=>setCart(prev=>prev.map(c=>c.id===item.id&&c.size===item.size?{...c,qty:c.qty+1}:c))}><Plus size={14}/></button></div>
                      <span className="font-display text-xl font-semibold">{fmt(priceFor(p,item.size)*item.qty)}</span>
                    </div>
                  </div>
                </motion.div>);})}</AnimatePresence>
            </div>
            <div className="p-6 border-t border-black/10 bg-white/60">
              <div className="flex justify-between text-sm text-black/55"><span>{ar?'التوصيل':'Delivery'}</span><span>{ar?'غير محدد':'Not configured'}</span></div>
              <div className="flex justify-between items-end mt-5"><span className="tracking-widest uppercase text-xs text-black/50">{t('subtotal')}</span><span className="font-display text-3xl font-semibold">{fmt(subtotal)}</span></div>
              <p className="mt-4 text-sm text-black/60" role="status">{ar?'الطلب غير متاح حالياً. الأسعار المعروضة غير مؤكدة.':'Ordering is currently unavailable. Displayed prices are unverified.'}</p>
              <button disabled className="w-full mt-5 bg-[#1C1611]/50 text-white py-4 rounded-full font-semibold tracking-widest uppercase text-sm cursor-not-allowed">{t('checkout')}</button>
            </div>
          </>}
          <AnimatePresence>{toast&&<CartToast message={toast} cartLabel={t('cart')} onOpenCart={()=>setCartOpen(true)} inDrawer/>}</AnimatePresence>
        </motion.aside>
      </>)}</AnimatePresence>

      {/* Toast */}
      <AnimatePresence>{toast&&!cartOpen&&<CartToast message={toast} cartLabel={t('cart')} onOpenCart={()=>setCartOpen(true)}/>}</AnimatePresence>
    </div>
  );
}
