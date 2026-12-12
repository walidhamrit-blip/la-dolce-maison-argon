/**
 * Traductions du panneau d'administration (français et arabe).
 * Indépendantes de la langue de la vitrine. Aucune chaîne n'est affichée
 * sans passer par ce fichier.
 */
export type AdminLang = 'fr' | 'ar';

export interface AdminDict {
  dir: 'ltr' | 'rtl';
  label: string;
  appName: string;
  appSub: string;
  demo: string;
  login: {
    title: string;
    subtitle: string;
    email: string;
    password: string;
    submit: string;
    totpTitle: string;
    totpSubtitle: string;
    code: string;
    verify: string;
    back: string;
    recovery: string;
    recoveryTitle: string;
    recoveryCode: string;
    recoverySubmit: string;
    locked: string;
    demoWarn: string;
  };
  nav: {
    dashboard: string;
    security: string;
    audit: string;
    logout: string;
    site: string;
  };
  dash: {
    title: string;
    account: string;
    roles: string;
    totp: string;
    totpOn: string;
    totpOff: string;
    recoveryCodes: string;
    sessionRules: string;
    absolute: string;
    idle: string;
    lockout: string;
    attempts: string;
    system: string;
    engine: string;
    migrations: string;
    orders: string;
    disabled: string;
    auditEvents: string;
    notice: string;
    phase2: string;
  };
  sec: {
    title: string;
    sessions: string;
    current: string;
    created: string;
    lastSeen: string;
    expires: string;
    revoke: string;
    revokeAll: string;
    revokeOthers: string;
    password: string;
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
    changePassword: string;
    recoveryTitle: string;
    recoveryDesc: string;
    regenerate: string;
    recoveryWarning: string;
    noSessions: string;
  };
  audit: {
    title: string;
    when: string;
    who: string;
    action: string;
    entity: string;
    summary: string;
    more: string;
    empty: string;
    readOnly: string;
  };
  common: {
    loading: string;
    error: string;
    retry: string;
    cancel: string;
    copy: string;
    copied: string;
    close: string;
    yes: string;
    no: string;
  };
}

const fr: AdminDict = {
  dir: 'ltr',
  label: 'FR',
  appName: 'La Dolce Maison',
  appSub: 'Administration',
  demo: 'Démonstration',
  login: {
    title: 'Connexion',
    subtitle: 'Accès réservé au propriétaire. Double authentification obligatoire.',
    email: 'Adresse e-mail',
    password: 'Mot de passe',
    submit: 'Continuer',
    totpTitle: 'Double authentification',
    totpSubtitle: 'Saisissez le code à 6 chiffres de votre application d’authentification.',
    code: 'Code à 6 chiffres',
    verify: 'Vérifier',
    back: 'Recommencer',
    recovery: 'Utiliser un code de secours',
    recoveryTitle: 'Code de secours',
    recoveryCode: 'Code de secours',
    recoverySubmit: 'Valider',
    locked: 'Trop de tentatives. Réessayez dans quelques minutes.',
    demoWarn: 'Environnement de démonstration local. Aucune donnée client réelle.',
  },
  nav: {
    dashboard: 'Tableau de bord',
    security: 'Sécurité',
    audit: 'Journal d’audit',
    logout: 'Déconnexion',
    site: 'Voir la boutique',
  },
  dash: {
    title: 'Tableau de bord',
    account: 'Compte',
    roles: 'Rôles',
    totp: 'Double authentification',
    totpOn: 'Activée',
    totpOff: 'Non activée',
    recoveryCodes: 'Codes de secours restants',
    sessionRules: 'Règles de session',
    absolute: 'Durée maximale absolue',
    idle: 'Inactivité',
    lockout: 'Verrouillage',
    attempts: 'tentatives échouées',
    system: 'Système',
    engine: 'Moteur de base',
    migrations: 'Migrations',
    orders: 'Commandes',
    disabled: 'Désactivées',
    auditEvents: 'Entrées d’audit',
    notice: 'Information',
    phase2:
      'Phase 2 : authentification, rôles et journal d’audit. Les modules catalogue, commandes, contenus et apparence arrivent aux phases suivantes.',
  },
  sec: {
    title: 'Sécurité',
    sessions: 'Sessions actives',
    current: 'Session courante',
    created: 'Créée le',
    lastSeen: 'Dernière activité',
    expires: 'Expire le',
    revoke: 'Révoquer',
    revokeAll: 'Tout révoquer',
    revokeOthers: 'Révoquer les autres sessions',
    password: 'Changer le mot de passe',
    currentPassword: 'Mot de passe actuel',
    newPassword: 'Nouveau mot de passe',
    confirmPassword: 'Confirmation',
    changePassword: 'Modifier',
    recoveryTitle: 'Codes de secours',
    recoveryDesc: 'Codes à usage unique pour vous connecter si votre téléphone est indisponible.',
    regenerate: 'Générer de nouveaux codes',
    recoveryWarning: 'Les nouveaux codes remplacent les anciens. Ils ne seront affichés qu’une seule fois.',
    noSessions: 'Aucune session active.',
  },
  audit: {
    title: 'Journal d’audit',
    when: 'Horodatage',
    who: 'Acteur',
    action: 'Action',
    entity: 'Entité',
    summary: 'Résumé',
    more: 'Charger plus',
    empty: 'Aucune entrée enregistrée pour le moment.',
    readOnly: 'Journal en écriture seule : aucune entrée ne peut être modifiée ni supprimée.',
  },
  common: {
    loading: 'Chargement…',
    error: 'Une erreur est survenue.',
    retry: 'Réessayer',
    cancel: 'Annuler',
    copy: 'Copier',
    copied: 'Copié',
    close: 'Fermer',
    yes: 'Oui',
    no: 'Non',
  },
};

const ar: AdminDict = {
  dir: 'rtl',
  label: 'ع',
  appName: 'لا دولتشي ميزون',
  appSub: 'الإدارة',
  demo: 'بيئة تجريبية',
  login: {
    title: 'تسجيل الدخول',
    subtitle: 'الدخول مخصص للمالك. المصادقة الثنائية إلزامية.',
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    submit: 'متابعة',
    totpTitle: 'المصادقة الثنائية',
    totpSubtitle: 'أدخل الرمز المكوّن من ٦ أرقام من تطبيق المصادقة.',
    code: 'الرمز المكوّن من ٦ أرقام',
    verify: 'تحقق',
    back: 'إعادة',
    recovery: 'استخدام رمز استرداد',
    recoveryTitle: 'رمز الاسترداد',
    recoveryCode: 'رمز الاسترداد',
    recoverySubmit: 'تأكيد',
    locked: 'محاولات كثيرة. أعد المحاولة بعد دقائق.',
    demoWarn: 'بيئة تجريبية محلية. لا توجد بيانات عملاء حقيقية.',
  },
  nav: {
    dashboard: 'لوحة التحكم',
    security: 'الأمان',
    audit: 'سجل التدقيق',
    logout: 'تسجيل الخروج',
    site: 'عرض المتجر',
  },
  dash: {
    title: 'لوحة التحكم',
    account: 'الحساب',
    roles: 'الأدوار',
    totp: 'المصادقة الثنائية',
    totpOn: 'مفعّلة',
    totpOff: 'غير مفعّلة',
    recoveryCodes: 'رموز الاسترداد المتبقية',
    sessionRules: 'قواعد الجلسة',
    absolute: 'المدة القصوى',
    idle: 'الخمول',
    lockout: 'القفل',
    attempts: 'محاولات فاشلة',
    system: 'النظام',
    engine: 'محرك قاعدة البيانات',
    migrations: 'الترحيلات',
    orders: 'الطلبات',
    disabled: 'معطّلة',
    auditEvents: 'إدخالات التدقيق',
    notice: 'معلومة',
    phase2:
      'المرحلة الثانية: المصادقة والأدوار وسجل التدقيق. وحدات الكتالوج والطلبات والمحتويات والمظهر تأتي في المراحل التالية.',
  },
  sec: {
    title: 'الأمان',
    sessions: 'الجلسات النشطة',
    current: 'الجلسة الحالية',
    created: 'أُنشئت في',
    lastSeen: 'آخر نشاط',
    expires: 'تنتهي في',
    revoke: 'إبطال',
    revokeAll: 'إبطال الكل',
    revokeOthers: 'إبطال الجلسات الأخرى',
    password: 'تغيير كلمة المرور',
    currentPassword: 'كلمة المرور الحالية',
    newPassword: 'كلمة المرور الجديدة',
    confirmPassword: 'التأكيد',
    changePassword: 'تعديل',
    recoveryTitle: 'رموز الاسترداد',
    recoveryDesc: 'رموز لمرة واحدة للدخول عند تعذّر استخدام الهاتف.',
    regenerate: 'إنشاء رموز جديدة',
    recoveryWarning: 'الرموز الجديدة تحلّ محل القديمة. تُعرض مرة واحدة فقط.',
    noSessions: 'لا توجد جلسات نشطة.',
  },
  audit: {
    title: 'سجل التدقيق',
    when: 'الوقت',
    who: 'الفاعل',
    action: 'الإجراء',
    entity: 'الكيان',
    summary: 'الملخص',
    more: 'عرض المزيد',
    empty: 'لا توجد إدخالات بعد.',
    readOnly: 'السجل للقراءة فقط: لا يمكن تعديل أي إدخال أو حذفه.',
  },
  common: {
    loading: 'جارٍ التحميل…',
    error: 'حدث خطأ.',
    retry: 'إعادة المحاولة',
    cancel: 'إلغاء',
    copy: 'نسخ',
    copied: 'تم النسخ',
    close: 'إغلاق',
    yes: 'نعم',
    no: 'لا',
  },
};

export const ADMIN_DICTS: Record<AdminLang, AdminDict> = { fr, ar };

export function adminDict(lang: AdminLang): AdminDict {
  return ADMIN_DICTS[lang];
}
