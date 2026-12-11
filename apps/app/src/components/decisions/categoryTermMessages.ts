import type { Messages } from 'next-intl';

import type { Locale } from '@/lib/i18n';

type DistrictMessages = {
  develop: { [Key in keyof Messages['decisions']['develop']]?: string };
  proposals: { [Key in keyof Messages['decisions']['proposals']]?: string };
  paperBallot: { [Key in keyof Messages['paperBallot']]?: string };
};

export const categoryTermMessages = {
  en: {
    develop: {
      categoryColumn: 'District',
      noFilteredEntriesDescription: 'Try another search or district.',
      confirmSelectionsDescription:
        '{count, plural, one {# proposal advances} other {# proposals advance}} to the ballot and {notAdvancedCount, plural, one {# is} other {# are}} not advanced. An admin reviews every district and publishes the ballot.',
      unconfirmCategorySelectionsDescription:
        'The district goes back to deliberating. Nothing is lost. Confirm it again when you are done.',
      confirmCategorySelectionsError:
        'Could not confirm the selections of this district. Try again.',
      unconfirmCategorySelectionsError:
        'Could not unconfirm the selections of this district. Try again.',
      categoriesTab: 'Districts',
      categoriesTableLabel: 'Districts and their confirms',
      categoriesCount: '{count, plural, one {# district} other {# districts}}',
      noMappedCategoriesStatus: 'No district is assigned',
      advancingAcrossCategories:
        '{advancing} advancing across {confirmed, plural, one {# confirmed district} other {# confirmed districts}}',
      waitingOnCategories:
        'Waiting on {count, plural, one {# district} other {# districts}}',
      publishDescription:
        "You are publishing {count, plural, one {# ballot entry} other {# ballot entries}} across {categories, plural, one {# district} other {# districts}}. Selections can no longer change. This can't be undone.",
      publishVotingDescription:
        "You are publishing {count, plural, one {# ballot entry} other {# ballot entries}} across {categories, plural, one {# district} other {# districts}}. Voting opens on {date}. Selections can no longer change. This can't be undone.",
      publishNotConfirmedError:
        'Every district must be confirmed before you publish.',
      categoriesLoadError: 'Could not load the districts',
      categoryNotFoundTitle: 'District not found',
      sourcesAcrossCategoriesCount:
        '{count, plural, one {# proposal} other {# proposals}} across {categories, plural, one {# district} other {# districts}}',
      noFilteredSourcesDescription: 'Try another district.',
    },
    proposals: {
      allCategoriesOption: 'All districts',
      filterByCategoryLabel: 'Filter proposals by district',
    },
    paperBallot: {
      categoryLabel: 'District',
    },
  },
  ar: {
    develop: {
      categoryColumn: 'المنطقة',
      noFilteredEntriesDescription: 'جرّب بحثًا آخر أو منطقة أخرى.',
      confirmSelectionsDescription:
        '{count, plural, zero {لا يتقدّم أي مقترح} one {يتقدّم مقترح واحد} two {يتقدّم مقترحان} few {تتقدّم # مقترحات} many {يتقدّم # مقترحًا} other {يتقدّم # مقترح}} إلى ورقة الاقتراع، و{notAdvancedCount, plural, zero {لا يبقى أي مقترح دون تقدّم} one {لا يتقدّم مقترح واحد} two {لا يتقدّم مقترحان} few {لا تتقدّم # مقترحات} many {لا يتقدّم # مقترحًا} other {لا يتقدّم # مقترح}}. يراجع أحد المسؤولين كل منطقة وينشر ورقة الاقتراع.',
      unconfirmCategorySelectionsDescription:
        'تعود المنطقة إلى المداولة. لن يضيع شيء. أكّدها مرة أخرى عند الانتهاء.',
      confirmCategorySelectionsError:
        'تعذّر تأكيد اختيارات هذه المنطقة. حاول مرة أخرى.',
      unconfirmCategorySelectionsError:
        'تعذّر إلغاء تأكيد اختيارات هذه المنطقة. حاول مرة أخرى.',
      categoriesTab: 'المناطق',
      categoriesTableLabel: 'المناطق وحالات تأكيدها',
      categoriesCount:
        '{count, plural, zero {لا مناطق} one {منطقة واحدة} two {منطقتان} few {# مناطق} many {# منطقة} other {# منطقة}}',
      noMappedCategoriesStatus: 'لا توجد منطقة مُسندة',
      advancingAcrossCategories:
        '{advancing} يتقدم في {confirmed, plural, zero {# منطقة مؤكَّدة} one {منطقة مؤكَّدة واحدة} two {منطقتين مؤكَّدتين} few {# مناطق مؤكَّدة} many {# منطقة مؤكَّدة} other {# منطقة مؤكَّدة}}',
      waitingOnCategories:
        'في انتظار {count, plural, zero {# منطقة} one {منطقة واحدة} two {منطقتين} few {# مناطق} many {# منطقة} other {# منطقة}}',
      publishDescription:
        'أنت تنشر {count, plural, zero {لا مُدخلات} one {مُدخلًا واحدًا} two {مُدخلَين} few {# مُدخلات} many {# مُدخلًا} other {# مُدخل}} في ورقة الاقتراع عبر {categories, plural, zero {# منطقة} one {منطقة واحدة} two {منطقتين} few {# مناطق} many {# منطقة} other {# منطقة}}. لا يمكن تغيير الاختيارات بعد ذلك. لا يمكن التراجع عن هذا.',
      publishVotingDescription:
        'أنت تنشر {count, plural, zero {لا مُدخلات} one {مُدخلًا واحدًا} two {مُدخلَين} few {# مُدخلات} many {# مُدخلًا} other {# مُدخل}} في ورقة الاقتراع عبر {categories, plural, zero {# منطقة} one {منطقة واحدة} two {منطقتين} few {# مناطق} many {# منطقة} other {# منطقة}}. يبدأ التصويت في {date}. لا يمكن تغيير الاختيارات بعد ذلك. لا يمكن التراجع عن هذا.',
      publishNotConfirmedError: 'يجب تأكيد كل المناطق قبل النشر.',
      categoriesLoadError: 'تعذّر تحميل المناطق',
      categoryNotFoundTitle: 'لم يتم العثور على المنطقة',
      sourcesAcrossCategoriesCount:
        '{count, plural, zero {لا مقترحات} one {مقترح واحد} two {مقترحان} few {# مقترحات} many {# مقترحًا} other {# مقترح}} في {categories, plural, zero {أي منطقة} one {منطقة واحدة} two {منطقتين} few {# مناطق} many {# منطقة} other {# منطقة}}',
      noFilteredSourcesDescription: 'جرّب منطقة أخرى.',
    },
    proposals: {
      allCategoriesOption: 'جميع المناطق',
      filterByCategoryLabel: 'تصفية المقترحات حسب المنطقة',
    },
    paperBallot: {
      categoryLabel: 'المنطقة',
    },
  },
  bn: {
    develop: {
      categoryColumn: 'জেলা',
      noFilteredEntriesDescription: 'অন্যভাবে খুঁজুন বা অন্য জেলা বেছে নিন।',
      confirmSelectionsDescription:
        '{count, plural, one {#টি প্রস্তাব} other {#টি প্রস্তাব}} ব্যালটে এগিয়ে যাবে এবং {notAdvancedCount, plural, one {#টি} other {#টি}} এগোবে না। একজন অ্যাডমিন প্রতিটি জেলা পর্যালোচনা করে ব্যালট প্রকাশ করবেন।',
      unconfirmCategorySelectionsDescription:
        'জেলাটি আবার বিবেচনায় ফিরে যাবে। কিছুই হারাবে না। কাজ শেষ হলে আবার নিশ্চিত করুন।',
      confirmCategorySelectionsError:
        'এই জেলার নির্বাচন নিশ্চিত করা যায়নি। আবার চেষ্টা করুন।',
      unconfirmCategorySelectionsError:
        'এই জেলার নির্বাচনের নিশ্চিতকরণ বাতিল করা যায়নি। আবার চেষ্টা করুন।',
      categoriesTab: 'জেলাসমূহ',
      categoriesTableLabel: 'জেলা এবং তাদের নিশ্চিতকরণ',
      categoriesCount: '{count, plural, one {#টি জেলা} other {#টি জেলা}}',
      noMappedCategoriesStatus: 'কোনো জেলা বরাদ্দ করা হয়নি',
      advancingAcrossCategories:
        '{confirmed, plural, one {#টি নিশ্চিত জেলায়} other {#টি নিশ্চিত জেলায়}} {advancing}টি এগিয়ে যাচ্ছে',
      waitingOnCategories:
        '{count, plural, one {#টি জেলার} other {#টি জেলার}} অপেক্ষায়',
      publishDescription:
        'আপনি {categories, plural, one {#টি জেলায়} other {#টি জেলায়}} {count, plural, one {#টি ব্যালট এন্ট্রি} other {#টি ব্যালট এন্ট্রি}} প্রকাশ করছেন। নির্বাচন আর পরিবর্তন করা যাবে না। এটি পূর্বাবস্থায় ফেরানো যাবে না।',
      publishVotingDescription:
        'আপনি {categories, plural, one {#টি জেলায়} other {#টি জেলায়}} {count, plural, one {#টি ব্যালট এন্ট্রি} other {#টি ব্যালট এন্ট্রি}} প্রকাশ করছেন। ভোটদান শুরু হবে {date} তারিখে। নির্বাচন আর পরিবর্তন করা যাবে না। এটি পূর্বাবস্থায় ফেরানো যাবে না।',
      publishNotConfirmedError: 'প্রকাশ করার আগে প্রতিটি জেলা নিশ্চিত হতে হবে।',
      categoriesLoadError: 'জেলাগুলি লোড করা যায়নি',
      categoryNotFoundTitle: 'জেলাটি পাওয়া যায়নি',
      sourcesAcrossCategoriesCount:
        '{categories, plural, one {#টি জেলায়} other {#টি জেলায়}} {count, plural, one {#টি প্রস্তাব} other {#টি প্রস্তাব}}',
      noFilteredSourcesDescription: 'অন্য জেলা বেছে নিন।',
    },
    proposals: {
      allCategoriesOption: 'সব জেলা',
      filterByCategoryLabel: 'জেলা অনুসারে প্রস্তাবগুলি ফিল্টার করুন',
    },
    paperBallot: {
      categoryLabel: 'জেলা',
    },
  },
  es: {
    develop: {
      categoryColumn: 'Distrito',
      noFilteredEntriesDescription: 'Prueba con otra búsqueda u otro distrito.',
      confirmSelectionsDescription:
        '{count, plural, one {# propuesta avanza} other {# propuestas avanzan}} a la boleta y {notAdvancedCount, plural, one {# no avanza} other {# no avanzan}}. Un administrador revisa cada distrito y publica la boleta.',
      unconfirmCategorySelectionsDescription:
        'El distrito vuelve a estar en deliberación. No se pierde nada. Vuelve a confirmarlo cuando termines.',
      confirmCategorySelectionsError:
        'No se pudieron confirmar las selecciones de este distrito. Inténtalo de nuevo.',
      unconfirmCategorySelectionsError:
        'No se pudo anular la confirmación de las selecciones de este distrito. Inténtalo de nuevo.',
      categoriesTab: 'Distritos',
      categoriesTableLabel: 'Distritos y sus confirmaciones',
      categoriesCount: '{count, plural, one {# distrito} other {# distritos}}',
      noMappedCategoriesStatus: 'Ningún distrito está asignado',
      advancingAcrossCategories:
        '{advancing, plural, one {# avanza} other {# avanzan}} en {confirmed, plural, one {# distrito confirmado} other {# distritos confirmados}}',
      waitingOnCategories:
        'Esperando a {count, plural, one {# distrito} other {# distritos}}',
      publishDescription:
        'Vas a publicar {count, plural, one {# entrada de la boleta} other {# entradas de la boleta}} en {categories, plural, one {# distrito} other {# distritos}}. Las selecciones ya no se pueden cambiar. No se puede deshacer.',
      publishVotingDescription:
        'Vas a publicar {count, plural, one {# entrada de la boleta} other {# entradas de la boleta}} en {categories, plural, one {# distrito} other {# distritos}}. La votación se abre el {date}. Las selecciones ya no se pueden cambiar. No se puede deshacer.',
      publishNotConfirmedError:
        'Todos los distritos deben estar confirmados antes de publicar.',
      categoriesLoadError: 'No se pudieron cargar los distritos',
      categoryNotFoundTitle: 'Distrito no encontrado',
      sourcesAcrossCategoriesCount:
        '{count, plural, one {# propuesta} other {# propuestas}} en {categories, plural, one {# distrito} other {# distritos}}',
      noFilteredSourcesDescription: 'Prueba con otro distrito.',
    },
    proposals: {
      allCategoriesOption: 'Todos los distritos',
      filterByCategoryLabel: 'Filtrar propuestas por distrito',
    },
    paperBallot: {
      categoryLabel: 'Distrito',
    },
  },
  fr: {
    develop: {
      categoryColumn: 'District',
      noFilteredEntriesDescription:
        'Essayez une autre recherche ou un autre district.',
      confirmSelectionsDescription:
        '{count, plural, one {# proposition avance} other {# propositions avancent}} vers le bulletin et {notAdvancedCount, plural, one {# n’avance pas} other {# n’avancent pas}}. Un administrateur examine chaque district et publie le bulletin.',
      unconfirmCategorySelectionsDescription:
        'Le district repasse en délibération. Rien n’est perdu. Confirmez-le à nouveau quand vous avez terminé.',
      confirmCategorySelectionsError:
        'Impossible de confirmer les sélections de ce district. Réessayez.',
      unconfirmCategorySelectionsError:
        'Impossible d’annuler la confirmation des sélections de ce district. Réessayez.',
      categoriesTab: 'Districts',
      categoriesTableLabel: 'Districts et leurs confirmations',
      categoriesCount: '{count, plural, one {# district} other {# districts}}',
      noMappedCategoriesStatus: 'Aucun district n’est attribué',
      advancingAcrossCategories:
        '{advancing, plural, one {# avance} other {# avancent}} dans {confirmed, plural, one {# district confirmé} other {# districts confirmés}}',
      waitingOnCategories:
        'En attente de {count, plural, one {# district} other {# districts}}',
      publishDescription:
        'Vous publiez {count, plural, one {# entrée du bulletin} other {# entrées du bulletin}} dans {categories, plural, one {# district} other {# districts}}. Les sélections ne peuvent plus être modifiées. Cette action est irréversible.',
      publishVotingDescription:
        'Vous publiez {count, plural, one {# entrée du bulletin} other {# entrées du bulletin}} dans {categories, plural, one {# district} other {# districts}}. Le vote ouvre le {date}. Les sélections ne peuvent plus être modifiées. Cette action est irréversible.',
      publishNotConfirmedError:
        'Tous les districts doivent être confirmés avant la publication.',
      categoriesLoadError: 'Impossible de charger les districts',
      categoryNotFoundTitle: 'District introuvable',
      sourcesAcrossCategoriesCount:
        '{count, plural, one {# proposition} other {# propositions}} dans {categories, plural, one {# district} other {# districts}}',
      noFilteredSourcesDescription: 'Essayez un autre district.',
    },
    proposals: {
      allCategoriesOption: 'Tous les districts',
      filterByCategoryLabel: 'Filtrer les propositions par district',
    },
    paperBallot: {
      categoryLabel: 'District',
    },
  },
  hu: {
    develop: {
      categoryColumn: 'Körzet',
      noFilteredEntriesDescription: 'Próbálj másik keresést vagy körzetet.',
      confirmSelectionsDescription:
        '{count, plural, one {# javaslat kerül} other {# javaslat kerül}} a szavazólapra, és {notAdvancedCount, plural, one {# nem jut tovább} other {# nem jut tovább}}. Egy adminisztrátor minden körzetet átnéz, és közzéteszi a szavazólapot.',
      unconfirmCategorySelectionsDescription:
        'A körzet újra tanácskozás alá kerül. Semmi sem vész el. Ha végzett, erősítse meg újra.',
      confirmCategorySelectionsError:
        'Nem sikerült megerősíteni a körzet választásait. Próbálja újra.',
      unconfirmCategorySelectionsError:
        'Nem sikerült visszavonni a körzet választásainak megerősítését. Próbálja újra.',
      categoriesTab: 'Körzetek',
      categoriesTableLabel: 'Körzetek és megerősítéseik',
      categoriesCount: '{count, plural, one {# körzet} other {# körzet}}',
      noMappedCategoriesStatus: 'Egyik körzet sincs hozzárendelve',
      advancingAcrossCategories:
        '{advancing} továbbjut {confirmed, plural, one {# megerősített körzetben} other {# megerősített körzetben}}',
      waitingOnCategories:
        'Várakozás {count, plural, one {# körzetre} other {# körzetre}}',
      publishDescription:
        '{count, plural, one {# szavazólap-bejegyzést} other {# szavazólap-bejegyzést}} tesz közzé {categories, plural, one {# körzetben} other {# körzetben}}. A választások többé nem módosíthatók. Ez nem vonható vissza.',
      publishVotingDescription:
        '{count, plural, one {# szavazólap-bejegyzést} other {# szavazólap-bejegyzést}} tesz közzé {categories, plural, one {# körzetben} other {# körzetben}}. A szavazás kezdete: {date}. A választások többé nem módosíthatók. Ez nem vonható vissza.',
      publishNotConfirmedError:
        'Közzététel előtt minden körzetet meg kell erősíteni.',
      categoriesLoadError: 'Nem sikerült betölteni a körzeteket',
      categoryNotFoundTitle: 'A körzet nem található',
      sourcesAcrossCategoriesCount:
        '{count, plural, one {# javaslat} other {# javaslat}} {categories, plural, one {# körzetben} other {# körzetben}}',
      noFilteredSourcesDescription: 'Próbálj másik körzetet.',
    },
    proposals: {
      allCategoriesOption: 'Összes körzet',
      filterByCategoryLabel: 'Javaslatok szűrése körzet szerint',
    },
    paperBallot: {
      categoryLabel: 'Körzet',
    },
  },
  pt: {
    develop: {
      categoryColumn: 'Distrito',
      noFilteredEntriesDescription: 'Tente outra pesquisa ou outro distrito.',
      confirmSelectionsDescription:
        '{count, plural, one {# proposta avança} other {# propostas avançam}} para a cédula e {notAdvancedCount, plural, one {# não avança} other {# não avançam}}. Um administrador revisa cada distrito e publica a cédula.',
      unconfirmCategorySelectionsDescription:
        'O distrito volta a ficar em deliberação. Nada é perdido. Confirme-o de novo quando terminar.',
      confirmCategorySelectionsError:
        'Não foi possível confirmar as seleções deste distrito. Tente novamente.',
      unconfirmCategorySelectionsError:
        'Não foi possível cancelar a confirmação das seleções deste distrito. Tente novamente.',
      categoriesTab: 'Distritos',
      categoriesTableLabel: 'Distritos e suas confirmações',
      categoriesCount: '{count, plural, one {# distrito} other {# distritos}}',
      noMappedCategoriesStatus: 'Nenhum distrito está atribuído',
      advancingAcrossCategories:
        '{advancing} avançando em {confirmed, plural, one {# distrito confirmado} other {# distritos confirmados}}',
      waitingOnCategories:
        'Aguardando {count, plural, one {# distrito} other {# distritos}}',
      publishDescription:
        'Você está publicando {count, plural, one {# entrada da cédula} other {# entradas da cédula}} em {categories, plural, one {# distrito} other {# distritos}}. As seleções não podem mais ser alteradas. Não é possível desfazer.',
      publishVotingDescription:
        'Você está publicando {count, plural, one {# entrada da cédula} other {# entradas da cédula}} em {categories, plural, one {# distrito} other {# distritos}}. A votação abre em {date}. As seleções não podem mais ser alteradas. Não é possível desfazer.',
      publishNotConfirmedError:
        'Todos os distritos devem estar confirmados antes de publicar.',
      categoriesLoadError: 'Não foi possível carregar os distritos',
      categoryNotFoundTitle: 'Distrito não encontrado',
      sourcesAcrossCategoriesCount:
        '{count, plural, one {# proposta} other {# propostas}} em {categories, plural, one {# distrito} other {# distritos}}',
      noFilteredSourcesDescription: 'Tente outro distrito.',
    },
    proposals: {
      allCategoriesOption: 'Todos os distritos',
      filterByCategoryLabel: 'Filtrar propostas por distrito',
    },
    paperBallot: {
      categoryLabel: 'Distrito',
    },
  },
  so: {
    develop: {
      categoryColumn: 'Degmo',
      noFilteredEntriesDescription: 'Isku day raadin kale ama degmo kale.',
      confirmSelectionsDescription:
        '{count, plural, one {# soo jeedin ayaa u gudbaysa} other {# soo jeedin ayaa u gudbaya}} warqadda codbixinta, halka {notAdvancedCount, plural, one {# aanay gudbin} other {# aanay gudbin}}. Maamule ayaa dib u eegaya degmo kasta oo daabacaya warqadda codbixinta.',
      unconfirmCategorySelectionsDescription:
        'Degmadu waxay dib ugu noqonaysaa wadatashi. Waxba ma lumayaan. Mar kale xaqiiji markaad dhammayso.',
      confirmCategorySelectionsError:
        'Lama xaqiijin karin xulashooyinka degmadan. Isku day mar kale.',
      unconfirmCategorySelectionsError:
        'Lagama noqon karin xaqiijinta xulashooyinka degmadan. Isku day mar kale.',
      categoriesTab: 'Degmooyinka',
      categoriesTableLabel: 'Degmooyinka iyo xaqiijintooda',
      categoriesCount: '{count, plural, one {# degmo} other {# degmooyin}}',
      noMappedCategoriesStatus: 'Degmo lama qoondeyn',
      advancingAcrossCategories:
        '{advancing} ayaa gudbaya {confirmed, plural, one {# degmo oo la xaqiijiyay} other {# degmooyin oo la xaqiijiyay}}',
      waitingOnCategories:
        'Waxaa la sugayaa {count, plural, one {# degmo} other {# degmooyin}}',
      publishDescription:
        'Waxaad daabacaysaa {count, plural, one {# gelis warqadda codbixinta ah} other {# gelisyo warqadda codbixinta ah}} oo ku jira {categories, plural, one {# degmo} other {# degmooyin}}. Xulashooyinka mar dambe lama beddeli karo. Tan dib looma celin karo.',
      publishVotingDescription:
        'Waxaad daabacaysaa {count, plural, one {# gelis warqadda codbixinta ah} other {# gelisyo warqadda codbixinta ah}} oo ku jira {categories, plural, one {# degmo} other {# degmooyin}}. Codbixintu waxay furmaysaa {date}. Xulashooyinka mar dambe lama beddeli karo. Tan dib looma celin karo.',
      publishNotConfirmedError:
        'Degmo kasta waa in la xaqiijiyaa ka hor intaadan daabicin.',
      categoriesLoadError: 'Lama soo rari karin degmooyinka',
      categoryNotFoundTitle: 'Degmada lama helin',
      sourcesAcrossCategoriesCount:
        '{count, plural, one {# soo jeedin} other {# soo jeedinno}} oo ku kala baahsan {categories, plural, one {# degmo} other {# degmooyin}}',
      noFilteredSourcesDescription: 'Isku day degmo kale.',
    },
    proposals: {
      allCategoriesOption: 'Dhammaan degmooyinka',
      filterByCategoryLabel: 'Shaandhee soo jeedimaha degmada',
    },
    paperBallot: {
      categoryLabel: 'Degmo',
    },
  },
} satisfies Record<Locale, DistrictMessages>;
