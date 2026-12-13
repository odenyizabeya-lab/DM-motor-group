/* DM Motor Group - internationalisation engine.
 * Detection priority: ?lang= override > saved preference > IP country
 * (Cloudflare) > browser language. African countries are excluded from
 * automatic switching (site stays in its existing language unless the
 * visitor manually picks another language in the selector).
 * UI chrome is translated with the dictionary below (exact-string keys);
 * dynamic long-form content (vehicle descriptions) is translated by the
 * server /api/translate service with per-string caching. */
(function (global) {
  'use strict';
  var L = function (zh, de, fr, es, it, ja, ko, ru, ar) { return { zh: zh, de: de, fr: fr, es: es, it: it, ja: ja, ko: ko, ru: ru, ar: ar }; };
  var RAW = {
    'Home': L('首页', 'Startseite', 'Accueil', 'Inicio', 'Home', 'ホーム', '홈', 'Главная', 'الرئيسية'),
    'Showroom': L('展厅', 'Ausstellung', 'Vitrine', 'Sala de exposición', 'Showroom', 'ショールーム', '전시장', 'Шоурум', 'صالة العرض'),
    'Vehicle showroom': L('汽车展厅', 'Fahrzeugausstellung', 'Vitrine de véhicules', 'Sala de vehículos', 'Vetrina veicoli', '車両ショールーム', '차량 전시장', 'Шоурум автомобилей', 'معرض المركبات'),
    'Vehicle Sourcing': L('车辆寻源', 'Fahrzeugbeschaffung', 'Recherche de véhicule', 'Búsqueda de vehículos', 'Ricerca veicoli', '車両調達', '차량 소싱', 'Подбор автомобиля', 'شراء مركبة لك'),
    'Vehicle sourcing': L('车辆寻源', 'Fahrzeugbeschaffung', 'Recherche de véhicule', 'Búsqueda de vehículos', 'Ricerca veicoli', '車両調達', '차량 소싱', 'Подбор автомобиля', 'شراء مركبة لك'),
    'Luxury Vehicles': L('豪华汽车', 'Luxusfahrzeuge', 'Véhicules de luxe', 'Vehículos de lujo', 'Auto di lusso', '高級車', '럭셔리 차량', 'Роскошные автомобили', 'مركبات فاخرة'),
    'Luxury vehicles': L('豪华汽车', 'Luxusfahrzeuge', 'Véhicules de luxe', 'Vehículos de lujo', 'Auto di lusso', '高級車', '럭셔리 차량', 'Роскошные автомобили', 'مركبات فاخرة'),
    'SUVs': L('SUV车型', 'SUVs', 'SUV', 'SUV', 'SUV', 'SUV', 'SUV', 'Внедорожники', 'سيارات الدفع الرباعي'),
    'Motorcycles': L('摩托车', 'Motorräder', 'Motos', 'Motocicletas', 'Motociclette', 'バイク', '오토바이', 'Мотоциклы', 'دراجات نارية'),
    'Trucks': L('卡车', 'Lastkraftwagen', 'Camions', 'Camiones', 'Camioni', 'トラック', '트럭', 'Грузовики', 'شاحنات'),
    'About Us': L('关于我们', 'Über uns', 'À propos', 'Sobre nosotros', 'Chi siamo', '会社情報', '회사 소개', 'О нас', 'من نحن'),
    'About DM Motor Group': L('关于 DM Motor Group', 'Über DM Motor Group', 'À propos de DM Motor Group', 'Sobre DM Motor Group', 'Chi è DM Motor Group', 'DM Motor Groupについて', 'DM Motor Group 소개', 'О DM Motor Group', 'حول DM Motor Group'),
    'International Shipping': L('国际运输', 'Internationaler Versand', 'Expédition internationale', 'Envío internacional', 'Spedizione internazionale', '国際配送', '국제 운송', 'Международная доставка', 'الشحن الدولي'),
    'Vehicle Comparison': L('车辆对比', 'Fahrzeugvergleich', 'Comparaison de véhicules', 'Comparación de vehículos', 'Confronto veicoli', '車両比較', '차량 비교', 'Сравнение автомобилей', 'مقارنة المركبات'),
    'Vehicle comparison': L('车辆对比', 'Fahrzeugvergleich', 'Comparaison de véhicules', 'Comparación de vehículos', 'Confronto veicoli', '車両比較', '차량 비교', 'Сравнение автомобилей', 'مقارنة المركبات'),
    'Contact Us': L('联系我们', 'Kontakt', 'Contact', 'Contacto', 'Contatti', 'お問い合わせ', '문의하기', 'Связаться с нами', 'اتصل بنا'),
    'Search make, model, year or keyword…': L('搜索品牌、车型、年份或关键词…', 'Marke, Modell, Baujahr oder Stichwort suchen…', 'Rechercher marque, modèle, année ou mot-clé…', 'Buscar marca, modelo, año o palabra clave…', 'Cerca marca, modello, anno o parola chiave…', 'メーカー、モデル、年式、キーワードで検索…', '브랜드, 모델, 연식 또는 키워드 검색…', 'Поиск по марке, модели, году или ключевому слову…', 'ابحث بالعلامة أو الموديل أو السنة أو كلمة مفتاحية…'),
    'United States Automobile Dealership': L('美国汽车经销商', 'US-Automobilhändler', 'Concessionnaire automobile américain', 'Concesionario de automóviles de EE. UU.', 'Concessionaria automobilistica USA', 'アメリカの自動車ディーラー', '미국 자동차 딜러', 'Американский автодилер', 'وكالة سيارات أمريكية'),
    'Exceptional Automobiles. Distinctive Standards.': L('卓越汽车，卓越标准。', 'Außergewöhnliche Automobile. Besondere Standards.', 'Automobiles d’exception. Des standards d’excellence.', 'Automóviles excepcionales. Estándares distintivos.', 'Auto eccezionali. Standard distintivi.', '優れた自動車。際立った基準。', '뛰어난 자동차. 남다른 기준.', 'Исключительные автомобили. Высокие стандарты.', 'سيارات استثنائية. معايير مميزة.'),
    'Discover a carefully presented collection of exceptional automobiles from a United States-based dealership, with detailed vehicle presentations, transparent information and personalised purchasing assistance.': L('探索一家美国经销商精心呈现的卓越汽车系列，包含详细的车辆展示、透明的信息和个性化的购车协助。', 'Entdecken Sie eine sorgfältig präsentierte Auswahl außergewöhnlicher Automobile eines US-Händlers – mit detaillierten Fahrzeugpräsentationen, transparenten Informationen und persönlicher Kaufberatung.', 'Découvrez une sélection soignée d’automobiles d’exception d’un concessionnaire américain, avec des présentations détaillées, des informations transparentes et un accompagnement personnalisé.', 'Descubra una cuidada colección de automóviles excepcionales de un concesionario en EE. UU., con presentaciones detalladas de cada vehículo, información transparente y asistencia personalizada para la compra.', 'Scopri una selezione curata di automobili eccezionali da una concessionaria USA, con presentazioni dettagliate dei veicoli, informazioni trasparenti e assistenza personalizzata all’acquisto.', 'アメリカのディーラーが厳選した優れた自動車コレクションをご覧ください。詳細な車両紹介、透明性のある情報、パーソナルな購入サポートを提供します。', '미국 딜러가 엄선한 특별한 자동차 컬렉션을 만나보세요. 상세한 차량 소개와 투명한 정보, 맞춤형 구매 지원을 제공합니다.', 'Откройте для себя тщательно подобранную коллекцию исключительных автомобилей американского дилера — с подробными презентациями, прозрачной информацией и персональной помощью при покупке.', 'اكتشف مجموعة مختارة بعناية من السيارات الاستثنائية من وكالة أمريكية، مع عروض مفصلة للمركبات ومعلومات شفافة ومساعدة شخصية في الشراء.'),
    'Explore the collection': L('浏览车款', 'Sammlung entdecken', 'Explorer la collection', 'Explorar la colección', 'Esplora la collezione', 'コレクションを見る', '컬렉션 살펴보기', 'Смотреть коллекцию', 'استكشف التشكيلة'),
    'Watch the presentations': L('观看视频介绍', 'Präsentationen ansehen', 'Voir les présentations', 'Ver las presentaciones', 'Guarda le presentazioni', '紹介動画を見る', '소개 영상 보기', 'Смотреть презентации', 'شاهد العروض'),
    'Full-length video presentations': L('完整的视频介绍', 'Ausführliche Video-Präsentationen', 'Présentations vidéo complètes', 'Presentaciones en video completas', 'Presentazioni video complete', 'フルレングス動画プレゼンテーション', '풀 렝스 영상 소개', 'Полноценные видео-презентации', 'عروض فيديو كاملة'),
    'Need a hand choosing?': L('需要帮忙挑选？', 'Brauchen Sie Hilfe bei der Auswahl?', 'Besoin d’un coup de main pour choisir ?', '¿Necesitas ayuda para elegir?', 'Hai bisogno di aiuto per scegliere?', '選ぶお手伝いが必要ですか？', '선택에 도움이 필요하신가요?', 'Нужна помощь с выбором?', 'تحتاج مساعدة في الاختيار؟'),
    'Ask about any vehicle, price, availability, delivery or booking — our team answers right here in the messaging room.': L('有关任何车辆、价格、库存、交付或预订的问题——我们的团队就在这个聊天室中回复您。', 'Fragen Sie zu Fahrzeugen, Preis, Verfügbarkeit, Lieferung oder Buchung – unser Team antwortet direkt hier im Nachrichtenraum.', 'Posez vos questions sur les véhicules, les prix, la disponibilité, la livraison ou la réservation — notre équipe répond ici même dans la messagerie.', 'Pregunta por cualquier vehículo, precio, disponibilidad, entrega o reserva: nuestro equipo responde aquí mismo en el chat.', 'Chiedi informazioni su veicoli, prezzi, disponibilità, consegna o prenotazione: il nostro team risponde qui nella chat.', '車両、価格、在庫状況、納車、予約についてご質問ください — 当チームがこのチャットで回答します。', '차량, 가격, 재고, 배송 또는 예약에 대해 문의하세요 — 저희 팀이 바로 이 채팅에서 답변합니다.', 'Спрашивайте о любом автомобиле, цене, наличии, доставке или бронировании — наша команда отвечает прямо здесь, в чате.', 'اسألنا عن أي مركبة أو سعر أو توفر أو توصيل أو حجز — يرد فريقنا هنا في المحادثة مباشرة.'),
    'Message our team': L('联系我们的团队', 'Nachricht an unser Team', 'Écrire à notre équipe', 'Escribe a nuestro equipo', 'Scrivi al nostro team', 'チームにメッセージ', '팀에게 메시지 보내기', 'Написать нашей команде', 'راسل فريقنا'),
    'Featured Vehicles': L('精选车辆', 'Ausgewählte Fahrzeuge', 'Véhicules à la une', 'Vehículos destacados', 'Veicoli in evidenza', '注目車両', '추천 차량', 'Избранные автомобили', 'مركبات مميزة'),
    'FEATURED COLLECTION': L('精选系列', 'AUSGEWÄHLTE KOLLEKTION', 'COLLECTION À LA UNE', 'COLECCIÓN DESTACADA', 'COLLEZIONE IN EVIDENZA', '注目コレクション', '추천 컬렉션', 'ИЗБРАННАЯ КОЛЛЕКЦИЯ', 'التشكيلة المميزة'),
    'Hand-selected automobiles from the current collection — each presented with its own full-length video.': L('来自当前车库的精选汽车——每辆都有完整的专属视频介绍。', 'Handverlesene Automobile aus der aktuellen Kollektion – jedes mit eigenem ausführlichen Video präsentiert.', 'Automobiles sélectionnées dans la collection actuelle — chacune présentée en vidéo complète.', 'Automóviles seleccionados de la colección actual, cada uno con su propio video completo.', 'Automobili selezionate dalla collezione attuale, ognuna con il proprio video completo.', '現在のコレクションから厳選された自動車 — それぞれフルレングス動画でご紹介します。', '현재 컬렉션에서 엄선한 차량 — 각 차량마다 풀 렝스 영상으로 소개됩니다.', 'Отобранные автомобили из текущей коллекции — каждый с собственным полноценным видео.', 'سيارات مختارة بعناية من التشكيلة الحالية — كل منها مع فيديو كامل خاص به.'),
    'Vehicle showroom': L('汽车展厅', 'Fahrzeugausstellung', 'Vitrine de véhicules', 'Sala de vehículos', 'Vetrina veicoli', '車両ショールーム', '차량 전시장', 'Шоурум автомобилей', 'معرض المركبات'),
    'every vehicle in current inventory': L('当前库存中的所有车辆', 'alle Fahrzeuge im aktuellen Bestand', 'tous les véhicules en stock', 'todos los vehículos en inventario', 'tutti i veicoli in magazzino', '現在の在庫車両すべて', '현재 재고 차량 전체', 'весь текущий запас автомобилей', 'كل مركبة في المخزون الحالي'),
    'All vehicles': L('所有车辆', 'Alle Fahrzeuge', 'Tous les véhicules', 'Todos los vehículos', 'Tutti i veicoli', 'すべての車両', '모든 차량', 'Все автомобили', 'كل المركبات'),
    'Newest first': L('最新优先', 'Neueste zuerst', 'Les plus récents', 'Más recientes primero', 'Più recenti prima', '新しい順', '최신순', 'Сначала новые', 'الأحدث أولاً'),
    'Price: low to high': L('价格：低到高', 'Preis: niedrig bis hoch', 'Prix croissant', 'Precio: de menor a mayor', 'Prezzo: crescente', '価格：安い順', '가격: 낮은 순', 'Цена: по возрастанию', 'السعر: من الأقل إلى الأعلى'),
    'Price: high to low': L('价格：高到低', 'Preis: hoch bis niedrig', 'Prix décroissant', 'Precio: de mayor a menor', 'Prezzo: decrescente', '価格：高い順', '가격: 높은 순', 'Цена: по убыванию', 'السعر: من الأعلى إلى الأقل'),
    'Year: newest': L('年份：最新', 'Baujahr: neueste', 'Année : récents', 'Año: más reciente', 'Anno: più recenti', '年式：新しい順', '연식: 최신순', 'Год: новые сначала', 'السنة: الأحدث'),
    'Year: oldest': L('年份：最旧', 'Baujahr: älteste', 'Année : anciens', 'Año: más antiguo', 'Anno: più vecchi', '年式：古い順', '연식: 오래된 순', 'Год: старые сначала', 'السنة: الأقدم'),
    'Lowest mileage': L('里程最低', 'Niedrigste Laufleistung', 'Faible kilométrage', 'Menor kilometraje', 'Chilometraggio più basso', '走行距離が少ない順', '주행거리 낮은 순', 'Наименьший пробег', 'أقل عداد مسافة'),
    'PURCHASE': L('购买', 'KAUFEN', 'ACHAT', 'COMPRA', 'ACQUISTO', '購入', '구매', 'ПОКУПКА', 'الشراء'),
    'Secure purchase': L('安全购买', 'Sicherer Kauf', 'Achat sécurisé', 'Compra segura', 'Acquisto sicuro', '安全な購入', '안전한 구매', 'Безопасная покупка', 'شراء آمن'),
    '✓ Written price confirmation before payment': L('✓ 付款前书面确认价格', '✓ Schriftliche Preisbestätigung vor Zahlung', '✓ Confirmation écrite du prix avant paiement', '✓ Confirmación de precio por escrito antes del pago', '✓ Conferma del prezzo per iscritto prima del pagamento', '✓ 支払い前の価格の書面確認', '✓ 결제 전 가격 서면 확인', '✓ Письменное подтверждение цены перед оплатой', '✓ تأكيد كتابي للسعر قبل الدفع'),
    '✓ Receipt verified by our accounts team': L('✓ 收据由我们的财务团队核实', '✓ Beleg wird von unserem Buchhaltungsteam geprüft', '✓ Reçu vérifié par notre service comptable', '✓ Recibo verificado por nuestro equipo contable', '✓ Ricevuta verificata dal nostro team contabile', '✓ 領収書は経理チームが確認します', '✓ 영수증은 회계팀이 확인합니다', '✓ Чек проверяется нашим финансовым отделом', '✓ يتحقق فريقنا المحاسبي من الإيصال'),
    '✓ Insured delivery arranged': L('✓ 安排保险运输', '✓ Versicherte Lieferung wird organisiert', '✓ Livraison assurée organisée', '✓ Entrega asegurada organizada', '✓ Consegna assicurata organizzata', '✓ 保険付き配送を手配', '✓ 보험 배송 주선', '✓ Организуем застрахованную доставку', '✓ ترتيب توصيل مؤمّن عليه'),
    'Message DM Motor Group about this vehicle': L('就这辆车联系 DM Motor Group', 'Nachricht an DM Motor Group zu diesem Fahrzeug', 'Contacter DM Motor Group au sujet de ce véhicule', 'Mensaje a DM Motor Group sobre este vehículo', 'Messaggio a DM Motor Group su questo veicolo', 'この車両についてDM Motor Groupにメッセージ', '이 차량에 대해 DM Motor Group에 메시지', 'Написать DM Motor Group об этом автомобиле', 'رسالة إلى DM Motor Group حول هذه المركبة'),
    'Share Vehicle': L('分享车辆', 'Fahrzeug teilen', 'Partager le véhicule', 'Compartir vehículo', 'Condividi veicolo', '車両を共有', '차량 공유', 'Поделиться автомобилем', 'شارك المركبة'),
    'PURCHASE NOW': L('立即购买', 'JETZT KAUFEN', 'ACHETER MAINTENANT', 'COMPRAR AHORA', 'ACQUISTA ORA', '今すぐ購入', '지금 구매', 'КУПИТЬ СЕЙЧАС', 'اشترِ الآن'),
    'Request the selling price': L('索要售价', 'Verkaufspreis anfragen', 'Demander le prix de vente', 'Solicitar el precio de venta', 'Richiedi il prezzo di vendita', '販売価格をリクエスト', '판매 가격 문의', 'Запросить цену продажи', 'اطلب سعر البيع'),
    'Ask about this vehicle': L('咨询这辆车', 'Zu diesem Fahrzeug fragen', 'Poser une question sur ce véhicule', 'Consultar sobre este vehículo', 'Chiedi informazioni su questo veicolo', 'この車両について質問', '이 차량에 대해 문의', 'Спросить об этом автомобиле', 'اسأل عن هذه المركبة'),
    'Year': L('年份', 'Baujahr', 'Année', 'Año', 'Anno', '年式', '연식', 'Год', 'السنة'),
    'Mileage': L('里程', 'Laufleistung', 'Kilométrage', 'Kilometraje', 'Chilometraggio', '走行距離', '주행거리', 'Пробег', 'عداد المسافة'),
    'Engine': L('发动机', 'Motor', 'Moteur', 'Motor', 'Motore', 'エンジン', '엔진', 'Двигатель', 'المحرك'),
    'Transmission': L('变速箱', 'Getriebe', 'Boîte de vitesses', 'Transmisión', 'Trasmissione', 'トランスミッション', '변속기', 'Коробка передач', 'ناقل الحركة'),
    'Fuel': L('燃油', 'Kraftstoff', 'Carburant', 'Combustible', 'Carburante', '燃料', '연료', 'Топливо', 'الوقود'),
    'Body': L('车身', 'Karosserie', 'Carrosserie', 'Carrocería', 'Carrozzeria', 'ボディ', '바디', 'Кузов', 'الهيكل'),
    'Condition': L('车况', 'Zustand', 'État', 'Estado', 'Condizioni', '状態', '상태', 'Состояние', 'الحالة'),
    'Location': L('地点', 'Standort', 'Emplacement', 'Ubicación', 'Posizione', '所在地', '위치', 'Расположение', 'الموقع'),
    'Specification dossier': L('规格档案', 'Technische Daten', 'Dossier technique', 'Ficha técnica', 'Scheda tecnica', '仕様書', '사양서', 'Технический паспорт', 'ملف المواصفات'),
    'Full specifications': L('完整规格', 'Vollständige Spezifikationen', 'Spécifications complètes', 'Especificaciones completas', 'Specifiche complete', '全仕様', '전체 사양', 'Полные характеристики', 'المواصفات الكاملة'),
    'Vehicle parts gallery': L('车辆部件画廊', 'Fahrzeugteile-Galerie', 'Galerie des composants', 'Galería de componentes', 'Galleria dei componenti', '車両パーツギャラリー', '차량 부품 갤러리', 'Галерея компонентов', 'معرض أجزاء المركبة'),
    'Complete vehicle details': L('车辆完整详情', 'Vollständige Fahrzeugdetails', 'Détails complets du véhicule', 'Detalles completos del vehículo', 'Dettagli completi del veicolo', '車両詳細情報', '전체 차량 상세', 'Полные данные автомобиля', 'تفاصيل المركبة الكاملة'),
    'Vehicle description': L('车辆描述', 'Fahrzeugbeschreibung', 'Description du véhicule', 'Descripción del vehículo', 'Descrizione del veicolo', '車両説明', '차량 설명', 'Описание автомобиля', 'وصف المركبة'),
    'Equipment': L('配置', 'Ausstattung', 'Équipements', 'Equipamiento', 'Equipaggiamento', '装備', '장비', 'Оснащение', 'التجهيزات'),
    'Documentation & history': L('文件与历史', 'Dokumente & Historie', 'Documents & historique', 'Documentación e historial', 'Documenti e storia', '書類と履歴', '서류 및 이력', 'Документы и история', 'المستندات والسجل'),
    'How buying works': L('购车流程', 'So funktioniert der Kauf', 'Comment acheter', 'Cómo funciona la compra', 'Come funziona l’acquisto', '購入の流れ', '구매 방법', 'Как проходит покупка', 'كيف تتم عملية الشراء'),
    'Delivery & collection': L('交付与提车', 'Lieferung & Abholung', 'Livraison & retrait', 'Entrega y recogida', 'Consegna e ritiro', '納車と受け取り', '배송 및 수령', 'Доставка и получение', 'التوصيل والاستلام'),
    'Why buy from DM Motor Group': L('为何选择 DM Motor Group', 'Warum bei DM Motor Group kaufen', 'Pourquoi acheter chez DM Motor Group', 'Por qué comprar en DM Motor Group', 'Perché acquistare da DM Motor Group', 'DM Motor Groupで買う理由', 'DM Motor Group에서 구매해야 하는 이유', 'Почему стоит покупать в DM Motor Group', 'لماذا تشتري من DM Motor Group'),
    'Vehicle questions, answered': L('车辆常见问题解答', 'Fahrzeugfragen, beantwortet', 'Questions sur le véhicule, réponses', 'Preguntas sobre el vehículo, respondidas', 'Domande sul veicolo, risposte', '車両に関する質問と回答', '차량 질문 답변', 'Вопросы об автомобиле — ответы', 'أسئلة عن المركبة وإجاباتها'),
    'Similar Cars You May Like': L('您可能喜欢的类似汽车', 'Ähnliche Autos', 'Véhicules similaires', 'Coches similares', 'Auto simili', 'おすすめの類似車', '유사한 차량', 'Похожие автомобили', 'سيارات مشابهة قد تعجبك'),
    'More Cars You May Like': L('更多您可能喜欢的汽车', 'Weitere Autos', 'Plus de véhicules', 'Más coches', 'Altre auto', 'その他のおすすめ車', '더 많은 차량', 'Ещё автомобили', 'المزيد من السيارات'),
    'Checkout': L('结账', 'Kasse', 'Paiement', 'Pago', 'Checkout', 'チェックアウト', '체크아웃', 'Оформление заказа', 'إتمام الشراء'),
    'Review vehicle': L('查看车辆', 'Fahrzeug prüfen', 'Vérifier le véhicule', 'Revisar vehículo', 'Rivedi veicolo', '車両を確認', '차량 확인', 'Проверить автомобиль', 'مراجعة المركبة'),
    'Customer details': L('客户信息', 'Kundendaten', 'Coordonnées client', 'Datos del cliente', 'Dati cliente', 'お客様情報', '고객 정보', 'Данные покупателя', 'بيانات العميل'),
    'Payment': L('支付', 'Zahlung', 'Paiement', 'Pago', 'Pagamento', '支払い', '결제', 'Оплата', 'الدفع'),
    'Full name *': L('全名 *', 'Vollständiger Name *', 'Nom complet *', 'Nombre completo *', 'Nome completo *', 'フルネーム *', '성함 *', 'Полное имя *', 'الاسم الكامل *'),
    'Email address *': L('电子邮件地址 *', 'E-Mail-Adresse *', 'Adresse e-mail *', 'Correo electrónico *', 'Indirizzo e-mail *', 'メールアドレス *', '이메일 주소 *', 'Адрес эл. почты *', 'البريد الإلكتروني *'),
    'Telephone *': L('电话 *', 'Telefon *', 'Téléphone *', 'Teléfono *', 'Telefono *', '電話番号 *', '전화번호 *', 'Телефон *', 'الهاتف *'),
    'Country *': L('国家 *', 'Land *', 'Pays *', 'País *', 'Paese *', '国 *', '국가 *', 'Страна *', 'الدولة *'),
    'State / province': L('州/省', 'Bundesland / Provinz', 'État / province', 'Estado / provincia', 'Stato / provincia', '州/県', '주 / 지방', 'Штат / провинция', 'الولاية / المحافظة'),
    'City *': L('城市 *', 'Stadt *', 'Ville *', 'Ciudad *', 'Città *', '市町村 *', '도시 *', 'Город *', 'المدينة *'),
    'ZIP / postal code': L('邮编', 'PLZ / Postleitzahl', 'Code postal', 'Código postal', 'CAP', '郵便番号', '우편번호', 'Почтовый индекс', 'الرمز البريدي'),
    'Delivery address *': L('配送地址 *', 'Lieferadresse *', 'Adresse de livraison *', 'Dirección de entrega *', 'Indirizzo di consegna *', '配送先住所 *', '배송 주소 *', 'Адрес доставки *', 'عنوان التوصيل *'),
    'Additional delivery instructions': L('其他配送说明', 'Zusätzliche Lieferhinweise', 'Instructions de livraison supplémentaires', 'Instrucciones adicionales de entrega', 'Istruzioni aggiuntive per la consegna', '配送に関する追加情報', '배송 추가 안내', 'Дополнительные указания по доставке', 'تعليمات توصيل إضافية'),
    'How would you like to receive the vehicle?': L('您希望如何接收车辆？', 'Wie möchten Sie das Fahrzeug erhalten?', 'Comment souhaitez-vous recevoir le véhicule ?', '¿Cómo desea recibir el vehículo?', 'Come desidera ricevere il veicolo?', '車両の受け取り方法は？', '차량을 어떻게 받으시겠습니까?', 'Как вы хотите получить автомобиль?', 'كيف تريد استلام المركبة؟'),
    'Requested term': L('期望期限', 'Gewünschte Laufzeit', 'Durée souhaitée', 'Plazo solicitado', 'Durata richiesta', '希望期間', '요청 기간', 'Желаемый срок', 'المدة المطلوبة'),
    'Employment status': L('就业状况', 'Beschäftigungsstatus', 'Statut professionnel', 'Situación laboral', 'Situazione lavorativa', '雇用状況', '고용 상태', 'Трудовой статус', 'الحالة الوظيفية'),
    'Search': L('搜索', 'Suchen', 'Rechercher', 'Buscar', 'Cerca', '検索', '검색', 'Поиск', 'بحث'),
    'Sign in': L('登录', 'Anmelden', 'Se connecter', 'Iniciar sesión', 'Accedi', 'ログイン', '로그인', 'Войти', 'تسجيل الدخول'),
    'Create account': L('创建账户', 'Konto erstellen', 'Créer un compte', 'Crear cuenta', 'Crea account', 'アカウント作成', '계정 만들기', 'Создать аккаунт', 'إنشاء حساب'),
    'Continue': L('继续', 'Weiter', 'Continuer', 'Continuar', 'Continua', '続ける', '계속', 'Продолжить', 'متابعة'),
    'Cancel': L('取消', 'Abbrechen', 'Annuler', 'Cancelar', 'Annulla', 'キャンセル', '취소', 'Отмена', 'إلغاء'),
    'Save': L('保存', 'Speichern', 'Enregistrer', 'Guardar', 'Salva', '保存', '저장', 'Сохранить', 'حفظ'),
    'Close': L('关闭', 'Schließen', 'Fermer', 'Cerrar', 'Chiudi', '閉じる', '닫기', 'Закрыть', 'إغلاق'),
    'Back': L('返回', 'Zurück', 'Retour', 'Atrás', 'Indietro', '戻る', '뒤로', 'Назад', 'رجوع'),
    'Company & trust': L('公司与信任', 'Unternehmen & Vertrauen', 'Entreprise & confiance', 'Empresa y confianza', 'Azienda e fiducia', '会社と信頼', '회사 및 신뢰', 'Компания и доверие', 'الشركة والثقة'),
    'Vehicle Inspection Policy': L('车辆检测政策', 'Fahrzeugprüfrichtlinie', 'Politique d’inspection des véhicules', 'Política de inspección de vehículos', 'Politica di ispezione veicoli', '車両検査ポリシー', '차량 검사 정책', 'Политика осмотра автомобилей', 'سياسة فحص المركبات'),
    'Shipping and Delivery': L('运输与交付', 'Versand und Lieferung', 'Expédition et livraison', 'Envío y entrega', 'Spedizione e consegna', '配送と納車', '운송 및 배송', 'Доставка и отгрузка', 'الشحن والتوصيل'),
    'International Customer Information': L('国际客户信息', 'Informationen für internationale Kunden', 'Informations clients internationaux', 'Información para clientes internacionales', 'Informazioni clienti internazionali', '海外のお客様向け情報', '해외 고객 안내', 'Информация для иностранных клиентов', 'معلومات العملاء الدوليين'),
    'Frequently Asked Questions': L('常见问题', 'Häufige Fragen', 'Questions fréquentes', 'Preguntas frecuentes', 'Domande frequenti', 'よくある質問', '자주 묻는 질문', 'Частые вопросы', 'الأسئلة الشائعة'),
    'Customer support': L('客户支持', 'Kundensupport', 'Assistance client', 'Atención al cliente', 'Assistenza clienti', 'カスタマーサポート', '고객 지원', 'Поддержка клиентов', 'دعم العملاء'),
    'Business verification': L('企业验证', 'Unternehmensprüfung', 'Vérification d’entreprise', 'Verificación de la empresa', 'Verifica aziendale', '企業確認', '사업자 인증', 'Проверка компании', 'التحقق من الشركة'),
    'Legal': L('法律', 'Rechtliches', 'Mentions légales', 'Legal', 'Legale', 'リーガル', '법률', 'Юридическая информация', 'قانوني'),
    'Privacy Policy': L('隐私政策', 'Datenschutzerklärung', 'Politique de confidentialité', 'Política de privacidad', 'Informativa sulla privacy', 'プライバシーポリシー', '개인정보처리방침', 'Политика конфиденциальности', 'سياسة الخصوصية'),
    'Terms and Conditions': L('条款与条件', 'Allgemeine Geschäftsbedingungen', 'Conditions générales', 'Términos y condiciones', 'Termini e condizioni', '利用規約', '이용약관', 'Условия использования', 'الشروط والأحكام'),
    'Refund and Payment Policy': L('退款与付款政策', 'Rückerstattungs- und Zahlungsrichtlinie', 'Politique de remboursement et de paiement', 'Política de reembolsos y pagos', 'Politica di rimborso e pagamenti', '返金・支払いポリシー', '환불 및 결제 정책', 'Политика возвратов и оплаты', 'سياسة الاسترداد والدفع'),
    'Delivery Information': L('配送信息', 'Lieferinformationen', 'Informations de livraison', 'Información de entrega', 'Informazioni sulla consegna', '納車情報', '배송 안내', 'Информация о доставке', 'معلومات التوصيل'),
    'Why choose DM Motor Group?': L('为何选择 DM Motor Group？', 'Warum DM Motor Group?', 'Pourquoi choisir DM Motor Group ?', '¿Por qué elegir DM Motor Group?', 'Perché scegliere DM Motor Group?', 'DM Motor Groupを選ぶ理由', 'DM Motor Group를 선택해야 하는 이유', 'Почему выбирают DM Motor Group?', 'لماذا تختار DM Motor Group؟'),
    'Secure payment methods': L('安全支付方式', 'Sichere Zahlungsmethoden', 'Moyens de paiement sécurisés', 'Métodos de pago seguros', 'Metodi di pagamento sicuri', '安全な支払い方法', '안전한 결제 수단', 'Безопасные способы оплаты', 'طرق دفع آمنة'),
    'International customers': L('国际客户', 'Internationale Kunden', 'Clients internationaux', 'Clientes internacionales', 'Clienti internazionali', '海外のお客様', '해외 고객', 'Иностранные клиенты', 'العملاء الدوليون'),
    'Company information': L('公司信息', 'Unternehmensinformationen', 'Informations sur l’entreprise', 'Información de la empresa', 'Informazioni aziendali', '会社情報', '회사 정보', 'Информация о компании', 'معلومات الشركة'),
    'Secure Transactions': L('安全交易', 'Sichere Transaktionen', 'Transactions sécurisées', 'Transacciones seguras', 'Transazioni sicure', '安全な取引', '안전한 거래', 'Безопасные сделки', 'معاملات آمنة'),
    'Verified before dispatch': L('发货前核实', 'Vor Versand geprüft', 'Vérifié avant expédition', 'Verificado antes del envío', 'Verificato prima della spedizione', '発送前に確認', '발송 전 확인 완료', 'Проверено перед отправкой', 'تم التحقق قبل الشحن'),
    'Premium Vehicles': L('豪华车辆', 'Premiumfahrzeuge', 'Véhicules premium', 'Vehículos premium', 'Veicoli premium', 'プレミアム車両', '프리미엄 차량', 'Премиальные автомобили', 'مركبات ممتازة'),
    'Full-length video of every car': L('每辆车都有完整视频', 'Ausführliches Video zu jedem Auto', 'Vidéo complète de chaque voiture', 'Video completo de cada coche', 'Video completo di ogni auto', '全車フル動画付き', '모든 차량 풀 영상 제공', 'Полное видео каждого автомобиля', 'فيديو كامل لكل سيارة'),
    'International Services': L('国际服务', 'Internationale Dienstleistungen', 'Services internationaux', 'Servicios internacionales', 'Servizi internazionali', '国際サービス', '국제 서비스', 'Международные услуги', 'خدمات دولية'),
    'Export assistance available': L('提供出口协助', 'Exporthilfe verfügbar', 'Assistance à l’export disponible', 'Asistencia para exportación disponible', 'Assistenza all’esportazione disponibile', '輸出サポートあり', '수출 지원 가능', 'Доступна помощь с экспортом', 'مساعدة في التصدير متوفرة'),
    'Customer Support': L('客户支持', 'Kundensupport', 'Assistance client', 'Atención al cliente', 'Assistenza clienti', 'カスタマーサポート', '고객 지원', 'Поддержка клиентов', 'دعم العملاء'),
    'Real people, written replies': L('真人服务，书面回复', 'Echte Menschen, schriftliche Antworten', 'De vraies personnes, des réponses écrites', 'Personas reales, respuestas por escrito', 'Persone vere, risposte scritte', '専任スタッフが書面で回答', '실제 담당자가 서면으로 답변', 'Реальные люди, письменные ответы', 'أشخاص حقيقيون، ردود مكتوبة'),
    'Message DM Motor Group — vehicles, prices, availability, delivery, payments, bookings…': L('给 DM Motor Group 留言——车辆、价格、库存、交付、付款、预订…', 'Nachricht an DM Motor Group — Fahrzeuge, Preise, Verfügbarkeit, Lieferung, Zahlungen, Buchungen…', 'Message à DM Motor Group — véhicules, prix, disponibilité, livraison, paiements, réservations…', 'Mensaje a DM Motor Group: vehículos, precios, disponibilidad, entrega, pagos, reservas…', 'Messaggio a DM Motor Group: veicoli, prezzi, disponibilità, consegna, pagamenti, prenotazioni…', 'DM Motor Groupへのメッセージ — 車両、価格、在庫、納車、支払い、予約…', 'DM Motor Group에 메시지 — 차량, 가격, 재고, 배송, 결제, 예약…', 'Сообщение DM Motor Group — автомобили, цены, наличие, доставка, платежи, бронирование…', 'رسالة إلى DM Motor Group — المركبات والأسعار والتوفر والتوصيل والمدفوعات والحجوزات…'),
  };
  var DICT = {};
  ['zh', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'ru', 'ar'].forEach(function (code) {
    DICT[code] = {};
    Object.keys(RAW).forEach(function (en) { DICT[code][en] = RAW[en][code]; });
  });

  var LANGS = [
    { code: 'en', label: 'English', short: 'EN' },
    { code: 'zh', label: '中文 (简体)', short: '中文' },
    { code: 'de', label: 'Deutsch', short: 'DE' },
    { code: 'fr', label: 'Français', short: 'FR' },
    { code: 'es', label: 'Español', short: 'ES' },
    { code: 'it', label: 'Italiano', short: 'IT' },
    { code: 'ja', label: '日本語', short: '日本' },
    { code: 'ko', label: '한국어', short: '한국' },
    { code: 'ru', label: 'Русский', short: 'RU' },
    { code: 'ar', label: 'العربية', short: 'عربي', rtl: true },
  ];
  var RTL = { ar: true };
  var AFRICA = {};
  ('DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW').split(' ').forEach(function (c) { AFRICA[c] = 1; });
  var COUNTRY_LANG = {
    CN: 'zh', HK: 'zh', TW: 'zh', SG: 'zh', DE: 'de', AT: 'de', CH: 'de', FR: 'fr', BE: 'fr',
    ES: 'es', MX: 'es', IT: 'it', JP: 'ja', KR: 'ko', RU: 'ru', UA: 'ru', BY: 'ru', KZ: 'ru',
    SA: 'ar', AE: 'ar', QA: 'ar', KW: 'ar', OM: 'ar', BH: 'ar', JO: 'ar', LB: 'ar', IQ: 'ar',
    US: 'en', GB: 'en', CA: 'en', AU: 'en', NZ: 'en', IE: 'en',
  };
  function langFromBrowser(b) {
    var s = String(b || '').toLowerCase();
    if (s.indexOf('zh') === 0) return 'zh';
    if (s.indexOf('de') === 0) return 'de';
    if (s.indexOf('fr') === 0) return 'fr';
    if (s.indexOf('es') === 0) return 'es';
    if (s.indexOf('it') === 0) return 'it';
    if (s.indexOf('ja') === 0) return 'ja';
    if (s.indexOf('ko') === 0) return 'ko';
    if (s.indexOf('ru') === 0) return 'ru';
    if (s.indexOf('ar') === 0) return 'ar';
    if (s.indexOf('en') === 0) return 'en';
    return '';
  }
  function resolveLang(o) {
    o = o || {};
    var valid = {};
    LANGS.forEach(function (l) { valid[l.code] = 1; });
    if (o.query && valid[o.query]) return { lang: o.query, source: 'url' };
    if (o.stored && valid[o.stored]) return { lang: o.stored, source: 'saved' };
    var country = String(o.country || '').toUpperCase();
    if (country && AFRICA[country]) return { lang: 'en', source: 'africa-default' };
    if (country && COUNTRY_LANG[country]) return { lang: COUNTRY_LANG[country], source: 'country' };
    var bl = langFromBrowser(o.browser);
    if (bl) return { lang: bl, source: 'browser' };
    return { lang: 'en', source: 'default' };
  }

  var api = {
    DICT: DICT, LANGS: LANGS, AFRICA: AFRICA, resolveLang: resolveLang, langFromBrowser: langFromBrowser,
    current: 'en',
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  global.DM_I18N = api;
  if (typeof document === 'undefined') return;

  var LS_KEY = 'dm_lang';
  var queryLang = '';
  try { queryLang = new URLSearchParams(location.search).get('lang') || ''; } catch (e) {}
  var stored = '';
  try { stored = localStorage.getItem(LS_KEY) || ''; } catch (e) {}
  var initial = resolveLang({ query: queryLang, stored: stored, browser: (navigator.languages && navigator.languages[0]) || navigator.language });
  api.current = initial.lang;
  if (queryLang && initial.source === 'url') { try { localStorage.setItem(LS_KEY, initial.lang); } catch (e) {} }

  function setHtmlLang() {
    document.documentElement.lang = api.current === 'zh' ? 'zh-CN' : api.current;
    document.documentElement.dir = RTL[api.current] ? 'rtl' : 'ltr';
    var btn = document.getElementById('langBtnCode');
    if (btn) { var meta = LANGS.find(function (l) { return l.code === api.current; }); btn.textContent = meta ? meta.short : 'EN'; }
  }
  function translateString(text) {
    if (api.current === 'en' || !DICT[api.current]) return text;
    var t = DICT[api.current][text];
    return t == null ? text : t;
  }
  api.translateString = translateString;

  var applying = false;
  function applyTranslations(root) {
    if (applying) return;
    applying = true;
    try {
      setHtmlLang();
      if (api.current !== 'en' && DICT[api.current]) {
        var dict = DICT[api.current];
        var walker = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, {
          acceptNode: function (n) {
            var p = n.parentElement;
            if (!p) return NodeFilter.FILTER_REJECT;
            var tag = p.tagName;
            if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'CODE') return NodeFilter.FILTER_REJECT;
            return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
          },
        });
        var nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(function (n) {
          var raw = n.nodeValue;
          var key = raw.trim();
          var t = dict[key];
          if (t == null) return;
          var lead = raw.slice(0, raw.length - raw.trimStart().length);
          var trail = raw.slice(raw.trimEnd().length);
          n.nodeValue = lead + t + trail;
        });
        document.querySelectorAll('[placeholder]').forEach(function (el) {
          var v = el.getAttribute('placeholder');
          if (v && dict[v.trim()] != null) el.setAttribute('placeholder', dict[v.trim()]);
        });
      }
      translateDynamic(root || document.body);
    } finally { applying = false; }
  }
  api.apply = applyTranslations;

  var dynCache = {};
  try { dynCache = JSON.parse(localStorage.getItem('dm_i18n_dyn_' + api.current) || '{}'); } catch (e) { dynCache = {}; }
  var dynInFlight = false;
  var dynCooldownUntil = 0;
  function hashOf(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return 'h' + h.toString(36); }
  function translateDynamic(root) {
    if (api.current === 'en' || dynInFlight) return;
    if (Date.now() < dynCooldownUntil) return;
    var els = Array.prototype.slice.call((root || document).querySelectorAll('.detail-desc'));
    var todo = [];
    els.forEach(function (el) {
      if (el.dataset.i18nDone || el.dataset.i18nPending) return;
      var t = el.textContent.trim();
      if (t.length < 40) return;
      var h = hashOf(t);
      if (dynCache[h]) { el.textContent = dynCache[h]; el.dataset.i18nDone = '1'; }
      else todo.push({ el: el, text: t, h: h });
    });
    if (!todo.length) return;
    var batch = todo.slice(0, 6);
    batch.forEach(function (item) { item.el.dataset.i18nPending = '1'; });
    dynInFlight = true;
    fetch('/api/translate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lang: api.current, texts: batch.map(function (x) { return x.text; }) }),
    }).then(function (r) {
      if (r.status === 429) dynCooldownUntil = Date.now() + 60000;
      return r.json();
    }).then(function (j) {
      if (!j || !Array.isArray(j.translations)) return;
      batch.forEach(function (item, i) {
        var tr = j.translations[i];
        if (tr && tr !== item.text) { item.el.textContent = tr; item.el.dataset.i18nDone = '1'; dynCache[item.h] = tr; }
      });
      try { localStorage.setItem('dm_i18n_dyn_' + api.current, JSON.stringify(dynCache).slice(0, 200000)); } catch (e) {}
    }).catch(function () {}).then(function () {
      batch.forEach(function (item) { delete item.el.dataset.i18nPending; });
      dynInFlight = false;
    });
  }

  var scheduled = false;
  function scheduleApply() {
    if (scheduled || applying) return;
    scheduled = true;
    var run = function () {
      if (!scheduled) return;
      scheduled = false;
      applyTranslations(document.body);
    };
    /* rAF pauses in background tabs; the timer fallback guarantees the
     * pass still runs (first one wins, the other becomes a no-op) */
    requestAnimationFrame(run);
    setTimeout(run, 150);
  }

  function initSelector() {
    var btn = document.getElementById('langBtn');
    var menu = document.getElementById('langMenu');
    if (!btn || !menu) return;
    menu.innerHTML = LANGS.map(function (l) {
      return '<button type="button" data-langpick="' + l.code + '"' + (l.code === api.current ? ' class="on"' : '') + '>' + l.label + '</button>';
    }).join('');
    btn.addEventListener('click', function (e) { e.stopPropagation(); menu.hidden = !menu.hidden; });
    document.addEventListener('click', function () { menu.hidden = true; });
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('[data-langpick]');
      if (!b) return;
      var code = b.getAttribute('data-langpick');
      try { localStorage.setItem(LS_KEY, code); } catch (err) {}
      var u = new URL(location.href);
      u.searchParams.set('lang', code);
      location.href = u.toString();
    });
  }

  function boot() {
    initSelector();
    if (!document.body) return;
    applyTranslations(document.body);
    var obs = new MutationObserver(function () { if (!applying) scheduleApply(); });
    obs.observe(document.body, { childList: true, characterData: true, subtree: true });
    /* refine with IP country when we have no saved/query preference */
    if (!stored && !queryLang) {
      fetch('/api/geo/lang', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (geo) {
        if (!geo || !geo.lang || geo.lang === api.current) return;
        var again = resolveLang({ stored: stored, query: queryLang, country: geo.country, browser: (navigator.languages && navigator.languages[0]) || navigator.language });
        if (again.lang !== api.current) { api.current = again.lang; dynCache = {}; try { dynCache = JSON.parse(localStorage.getItem('dm_i18n_dyn_' + api.current) || '{}'); } catch (e) {} applyTranslations(document.body); }
      }).catch(function () {});
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof window !== 'undefined' ? window : globalThis);
