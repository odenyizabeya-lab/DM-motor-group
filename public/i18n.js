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
    'Payments are made by bank transfer to our verified company account in the name of DM Motor Group, and are confirmed only after our accounts team has verified the funds in our bank account.': L('付款通过银行转账至以 DM Motor Group 名义开设的我们核实的公司账户，并且仅在我们的财务团队核实银行账户中的资金后才确认。', 'Zahlungen erfolgen per Banküberweisung auf unser geprüftes Firmenkonto im Namen der DM Motor Group und werden erst bestätigt, nachdem unser Buchhaltungsteam die Mittel auf unserem Bankkonto geprüft hat.', 'Les paiements sont effectués par virement bancaire sur notre compte d’entreprise vérifié au nom de DM Motor Group et confirmés uniquement après vérification des fonds par notre service comptable.', 'Los pagos se realizan por transferencia bancaria a nuestra cuenta empresarial verificada a nombre de DM Motor Group y se confirman solo después de que nuestro equipo contable verifique los fondos en nuestra cuenta.', 'I pagamenti vengono effettuati tramite bonifico bancario sul nostro conto aziendale verificato a nome di DM Motor Group e confermati solo dopo che il nostro team contabile ha verificato i fondi sul nostro conto.', 'お支払いはDM Motor Group名義の確認済み法人銀行口座への銀行振込で行われ、経理チームが口座で入金を確認した後にのみ確定します。', '결제는 DM Motor Group 명의의 확인된 회사 은행 계좌로 은행 이체하며, 회계팀이 계좌에서 자금을 확인한 후에만 확정됩니다.', 'Оплата производится банковским переводом на наш проверенный корпоративный счёт на имя DM Motor Group и подтверждается только после проверки средств нашим финансовым отделом на нашем банковском счёте.', 'تُدفع المدفوعات بتحويل بنكي إلى حسابنا المؤسسي الموثّق باسم DM Motor Group، ولا تُؤكَّد إلا بعد تحقق فريقنا المحاسبي من الأموال في حسابنا البنكي.'),
    'We accept transfers from all major U.S. banks': L('我们接受所有主要美国银行的转账', 'Wir akzeptieren Überweisungen von allen großen US-Banken', 'Nous acceptons les virements de toutes les grandes banques américaines', 'Aceptamos transferencias de todos los bancos principales de EE. UU.', 'Accettiamo bonifici da tutte le principali banche USA', '米国の主要銀行からの振込を受け付けています', '미국 주요 은행의 이체를 모두 받습니다', 'Мы принимаем переводы от всех крупных банков США', 'نقبل التحويلات من جميع البنوك الأمريكية الكبرى'),
    'Secure payment portal for international automobile purchases. Only pay to the account shown on this page for your order.': L('国际汽车购买安全支付门户。请仅向本页面为您的订单显示的账户付款。', 'Sicheres Zahlungsportal für internationale Fahrzeugkäufe. Zahlen Sie nur auf das auf dieser Seite für Ihre Bestellung angegebene Konto.', 'Portail de paiement sécurisé pour achats automobiles internationaux. Ne payez qu’au compte indiqué sur cette page pour votre commande.', 'Portal de pago seguro para compras internacionales de automóviles. Pague solo a la cuenta indicada en esta página para su pedido.', 'Portale di pagamento sicuro per acquisti internazionali di automobili. Paga solo sul conto indicato in questa pagina per il tuo ordine.', '国際自動車購入向けの安全な支払いポータル。お支払いは本ページに表示された注文用口座のみにお願いします。', '국제 자동차 구매를 위한 안전한 결제 포털. 이 페이지에 표시된 주문 계좌로만 결제해 주세요.', 'Безопасный платёжный портал для международных покупок автомобилей. Платите только на счёт, указанный на этой странице для вашего заказа.', 'بوابة دفع آمنة لمشتريات السيارات الدولية. ادفع فقط إلى الحساب الموضح في هذه الصفحة لطلبك.'),
    'SSL secure checkout': L('SSL 安全结账', 'Sichere SSL-Kasse', 'Paiement SSL sécurisé', 'Pago seguro SSL', 'Checkout sicuro SSL', 'SSLセキュアチェックアウト', 'SSL 보안 결제', 'Безопасное оформление (SSL)', 'دفع آمن SSL'),
    '✓ Written price confirmation before dispatch': L('✓ 发货前书面确认价格', '✓ Schriftliche Preisbestätigung vor Versand', '✓ Confirmation écrite du prix avant expédition', '✓ Confirmación de precio por escrito antes del envío', '✓ Conferma del prezzo per iscritto prima della spedizione', '✓ 発送前の価格の書面確認', '✓ 발송 전 가격 서면 확인', '✓ Письменное подтверждение цены перед отправкой', '✓ تأكيد كتابي للسعر قبل الشحن'),
    'Exact amount to transfer': L('应转的确切金额', 'Exakter Überweisungsbetrag', 'Montant exact à transférer', 'Importe exacto a transferir', 'Importo esatto da trasferire', '振込金額（正確に）', '이체할 정확한 금액', 'Точная сумма перевода', 'المبلغ الدقيق للتحويل'),
    'Payment reference': L('付款参考', 'Zahlungsreferenz', 'Référence de paiement', 'Referencia de pago', 'Riferimento pagamento', '支払い参照番号', '결제 참조', 'Платёжный референс', 'مرجع الدفع'),
    'Generated when you place the order': L('下单时生成', 'Wird bei der Bestellung erstellt', 'Générée lors de la commande', 'Se genera al confirmar el pedido', 'Generata al effettuare l’ordine', '注文時に生成されます', '주문 시 생성됩니다', 'Создаётся при оформлении заказа', 'يُنشأ عند تقديم الطلب'),
    'Luxury Vehicles Collection': L('豪华汽车系列', 'Luxusfahrzeug-Kollektion', 'Collection de véhicules de luxe', 'Colección de vehículos de lujo', 'Collezione di veicoli di lusso', 'ラグジュアリー車コレクション', '럭셔리 차량 컬렉션', 'Коллекция роскошных автомобилей', 'تشكيلة المركبات الفاخرة'),
    'Hand-selected luxury cars, SUVs and supercars — each with its own full-length video presentation.': L('精选豪华轿车、SUV和超级跑车——每辆都有完整的专属视频介绍。', 'Handverlesene Luxusautos, SUVs und Supersportwagen – jedes mit eigener ausführlicher Video-Präsentation.', 'Voitures de luxe, SUV et supercars sélectionnés – chacun avec sa propre présentation vidéo complète.', 'Coches de lujo, SUV y superdeportivos seleccionados, cada uno con su propia presentación en video completo.', 'Auto di lusso, SUV e supercar selezionate, ognuna con la propria presentazione video completa.', '厳選されたラグジュアリーカー、SUV、スーパーカー — それぞれフルレングス動画プレゼンテーション付き。', '엄선한 럭셔리 카, SUV, 슈퍼카 — 각 차량마다 풀 렝스 영상 소개를 제공합니다.', 'Отобранные роскошные автомобили, внедорожники и суперкары — каждый с собственной полноценной видео-презентацией.', 'سيارات فاخرة وSUV وسيارات خارقة مختارة بعناية — كل منها مع عرض فيديو كامل خاص به.'),
    'Worldwide Delivery': L('全球交付', 'Weltweite Lieferung', 'Livraison mondiale', 'Entrega mundial', 'Consegna mondiale', '世界中への配送', '전 세계 배송', 'Доставка по всему миру', 'توصيل عالمي'),
    'Insured international shipping and export documentation, confirmed in writing before dispatch.': L('保险国际运输和出口单证，发货前以书面确认。', 'Versicherter internationaler Versand und Exportdokumente, vor Versand schriftlich bestätigt.', 'Expédition internationale assurée et documents d’exportation, confirmés par écrit avant l’envoi.', 'Envío internacional asegurado y documentación de exportación, confirmados por escrito antes del envío.', 'Spedizione internazionale assicurata e documenti di esportazione, confermati per iscritto prima della spedizione.', '保険付き国際配送と輸出書類を、発送前に書面で確認します。', '보험 국제 운송 및 수출 서류, 발송 전 서면 확인.', 'Застрахованная международная доставка и экспортные документы, подтверждение письменно перед отправкой.', 'شحن دولي مؤمّن عليه ومستندات تصدير، تُؤكَّد كتابةً قبل الشحن.'),
    "Can't Find Your Dream Car?": L('找不到您的梦想汽车？', 'Ihr Traumauto nicht gefunden?', 'Vous ne trouvez pas votre voiture de rêve ?', '¿No encuentras el coche de tus sueños?', 'Non trovi l’auto dei tuoi sogni?', '夢の車が見つかりませんか？', '꿈의 차량을 찾지 못하셨나요?', 'Не можете найти автомобиль мечты?', 'لا تجد سيارة أحلامك؟'),
    'Tell our sourcing team what you are looking for — we search the USA for you.': L('告诉我们的寻源团队您的需求——我们为您在美国各地寻找。', 'Sagen Sie unserem Beschaffungsteam, was Sie suchen – wir suchen in den USA für Sie.', 'Dites à notre équipe de recherche ce que vous cherchez — nous le recherchons pour vous aux États-Unis.', 'Dile a nuestro equipo de búsqueda qué buscas: lo buscamos por ti en EE. UU.', 'Di al nostro team di ricerca cosa cerchi: lo cerchiamo per te negli USA.', '調達チームにご希望をお伝えください — アメリカ全土でお探しします。', '소싱팀에 원하는 차량을 알려주세요 — 미국 전역에서 찾아드립니다.', 'Скажите нашей команде подбора, что вы ищете, — мы найдём это для вас в США.', 'أخبر فريق التوريد بما تبحث عنه — سنبحث عنه لك في أمريكا.'),
    'New Vehicles In Stock': L('新到库存车辆', 'Neue Fahrzeuge auf Lager', 'Nouveaux véhicules en stock', 'Vehículos nuevos en stock', 'Nuovi veicoli in stock', '新入荷車両', '신규 입고 차량', 'Новые поступления', 'مركبات جديدة في المخزون'),
    'Fresh arrivals are added regularly, every one presented with its own walkaround video.': L('新车定期上架，每辆都附有专属的环绕视频介绍。', 'Regelmäßig kommen Neuankömmlinge hinzu, jedes Fahrzeug mit eigenem Rundgang-Video präsentiert.', 'De nouveaux véhicules arrivent régulièrement, chacun présenté avec sa propre vidéo de visite.', 'Llegan vehículos nuevos regularmente, cada uno presentado con su propio video de recorrido.', 'Arrivano regolarmente nuovi veicoli, ognuno presentato con il proprio video di visita.', '新着車両が定期的に入荷し、それぞれクルマの紹介動画付きです。', '신규 차량이 정기적으로 입고되며, 각 차량마다 차량 소개 영상이 제공됩니다.', 'Новые поступления добавляются регулярно, каждый автомобиль — с собственным обзорным видео.', 'تصل مركبات جديدة بانتظام، وكل منها مع فيديو جولة خاص به.'),
    'Motorcycles, Trucks & More': L('摩托车、卡车等更多', 'Motorräder, Trucks & mehr', 'Motos, camions & plus', 'Motocicletas, camiones y más', 'Moto, camion e altro', 'バイク、トラックなど', '오토바이, 트럭 등', 'Мотоциклы, грузовики и многое другое', 'دراجات نارية وشاحنات وأكثر'),
    'Motorcycles, heavy trucks, vans and commercial vehicles are also in stock.': L('摩托车、重型卡车、厢式车和商用车也有库存。', 'Auch Motorräder, schwere Lkw, Vans und Nutzfahrzeuge sind vorrätig.', 'Motos, camions lourds, vans et véhicules commerciaux sont également en stock.', 'Motocicletas, camiones pesados, furgonetas y vehículos comerciales también están en stock.', 'Sono in stock anche moto, camion pesanti, van e veicoli commerciali.', 'バイク、大型トラック、バン、商用車も在庫があります。', '오토바이, 대형 트럭, 밴, 상용차도 재고가 있습니다.', 'Мотоциклы, тяжёлые грузовики, фургоны и коммерческие автомобили также в наличии.', 'تتوفر أيضًا الدراجات النارية والشاحنات الثقيلة والشاحنات الصغيرة والمركبات التجارية.'),
    'Discover more': L('了解更多', 'Mehr erfahren', 'Découvrir', 'Descubrir más', 'Scopri di più', '詳しく見る', '더 알아보기', 'Узнать больше', 'اكتشف المزيد'),
    'Featured': L('精选', 'Ausgewählt', 'À la une', 'Destacados', 'In evidenza', '注目', '추천', 'Избранное', 'مميزة'),
    'Luxury': L('豪华', 'Luxus', 'Luxe', 'Lujo', 'Lusso', 'ラグジュアリー', '럭셔리', 'Люкс', 'فاخرة'),
    'Sedans': L('轿车', 'Limousinen', 'Berlines', 'Sedanes', 'Berline', 'セダン', '세단', 'Седаны', 'سيدان'),
    'Sports Cars': L('跑车', 'Sportwagen', 'Voitures de sport', 'Deportivos', 'Auto sportive', 'スポーツカー', '스포츠카', 'Спорткары', 'سيارات رياضية'),
    'Electric': L('电动车', 'Elektro', 'Électrique', 'Eléctricos', 'Elettriche', '電気自動車', '전기차', 'Электромобили', 'كهربائية'),
    'Pickup Trucks': L('皮卡', 'Pickups', 'Pick-ups', 'Pickups', 'Pickup', 'ピックアップトラック', '픽업트럭', 'Пикапы', 'شاحنات بيك أب'),
    'Family': L('家用车', 'Familie', 'Familiales', 'Familiares', 'Famigliari', 'ファミリー', '패밀리', 'Семейные', 'عائلية'),
    'Heavy-Duty Trucks': L('重型卡车', 'Schwerlast-Lkw', 'Camions lourds', 'Camiones pesados', 'Camion pesanti', '大型トラック', '대형 트럭', 'Тяжёлые грузовики', 'شاحنات ثقيلة'),
    'Trailers': L('拖车', 'Anhänger', 'Remorques', 'Remolques', 'Rimorchi', 'トレーラー', '트레일러', 'Прицепы', 'مقطورات'),
    'Vans & Minibuses': L('厢式车与小型巴士', 'Vans & Kleinbusse', 'Vans & minibus', 'Furgonetas y minibuses', 'Van e minibus', 'バン＆ミニバス', '밴 및 미니버스', 'Фургоны и микроавтобусы', 'شاحنات صغيرة وحافلات صغيرة'),
    'Buses & Coaches': L('巴士与长途客车', 'Busse & Reisebusse', 'Bus & autocars', 'Autobuses', 'Autobus e pullman', 'バス＆コーチ', '버스 및 코치', 'Автобусы', 'حافلات'),
    'Commercial Vehicles': L('商用车', 'Nutzfahrzeuge', 'Véhicules commerciaux', 'Vehículos comerciales', 'Veicoli commerciali', '商用車', '상용차', 'Коммерческие автомобили', 'مركبات تجارية'),
    'Classic & Vintage': L('经典与老爷车', 'Klassik & Vintage', 'Classiques & vintage', 'Clásicos y vintage', 'Classiche e vintage', 'クラシック＆ヴィンテージ', '클래식 및 빈티지', 'Классика и винтаж', 'كلاسيكية وعتيقة'),
    'Other Vehicles': L('其他车辆', 'Andere Fahrzeuge', 'Autres véhicules', 'Otros vehículos', 'Altri veicoli', 'その他の車両', '기타 차량', 'Другие автомобили', 'مركبات أخرى'),
    'Customer account': L('客户账户', 'Kundenkonto', 'Compte client', 'Cuenta del cliente', 'Account cliente', 'お客様アカウント', '고객 계정', 'Аккаунт клиента', 'حساب العميل'),
    '→ Account': L('→ 账户', '→ Konto', '→ Compte', '→ Cuenta', '→ Account', '→ アカウント', '→ 계정', '→ Аккаунт', '→ الحساب'),
    'Email': L('电子邮件', 'E-Mail', 'E-mail', 'Correo electrónico', 'E-mail', 'メール', '이메일', 'Эл. почта', 'البريد الإلكتروني'),
    'Password': L('密码', 'Passwort', 'Mot de passe', 'Contraseña', 'Password', 'パスワード', '비밀번호', 'Пароль', 'كلمة المرور'),
    'Password (min 8 characters)': L('密码（至少8个字符）', 'Passwort (mind. 8 Zeichen)', 'Mot de passe (8 caractères min.)', 'Contraseña (mín. 8 caracteres)', 'Password (min. 8 caratteri)', 'パスワード（8文字以上）', '비밀번호 (최소 8자)', 'Пароль (мин. 8 символов)', 'كلمة المرور (8 أحرف على الأقل)'),
    'Full name': L('全名', 'Vollständiger Name', 'Nom complet', 'Nombre completo', 'Nome completo', '氏名', '성함', 'Полное имя', 'الاسم الكامل'),
    'Create my account': L('创建我的账户', 'Mein Konto erstellen', 'Créer mon compte', 'Crear mi cuenta', 'Crea il mio account', 'アカウントを作成', '내 계정 만들기', 'Создать мой аккаунт', 'إنشاء حسابي'),
    'Forgot password?': L('忘记密码？', 'Passwort vergessen?', 'Mot de passe oublié ?', '¿Olvidaste tu contraseña?', 'Password dimenticata?', 'パスワードをお忘れですか？', '비밀번호를 잊으셨나요?', 'Забыли пароль?', 'نسيت كلمة المرور؟'),
    'Your account email': L('您的账户邮箱', 'Ihre Konto-E-Mail', 'Votre e-mail de compte', 'Tu correo de la cuenta', 'La tua e-mail dell’account', 'アカウントのメール', '계정 이메일', 'Эл. почта вашего аккаунта', 'بريد حسابك الإلكتروني'),
    'Issue secure recovery code': L('获取安全恢复码', 'Sicheren Wiederherstellungscode senden', 'Recevoir un code de récupération sécurisé', 'Recibir código de recuperación seguro', 'Ricevi codice di recupero sicuro', '安全な復旧コードを受け取る', '안전한 복구 코드 받기', 'Получить код восстановления', 'احصل على رمز استرداد آمن'),
    'Your data, protected.': L('您的数据，受到保护。', 'Ihre Daten, geschützt.', 'Vos données, protégées.', 'Tus datos, protegidos.', 'I tuoi dati, protetti.', 'あなたのデータは保護されています。', '회원님의 데이터는 보호됩니다.', 'Ваши данные под защитой.', 'بياناتك محمية.'),
    'or': L('或者', 'oder', 'ou', 'o', 'oppure', 'または', '또는', 'или', 'أو'),
    'Secure sign-in with your Google account. We only receive your name, email address and profile picture.': L('使用 Google 账户安全登录。我们仅接收您的姓名、电子邮件地址和个人资料照片。', 'Sichere Anmeldung mit Ihrem Google-Konto. Wir erhalten nur Ihren Namen, Ihre E-Mail-Adresse und Ihr Profilbild.', 'Connexion sécurisée avec votre compte Google. Nous ne recevons que votre nom, votre adresse e-mail et votre photo de profil.', 'Inicio de sesión seguro con tu cuenta de Google. Solo recibimos tu nombre, correo electrónico y foto de perfil.', 'Accesso sicuro con il tuo account Google. Riceviamo solo nome, indirizzo e-mail e foto del profilo.', 'Googleアカウントで安全にログイン。お名前、メールアドレス、プロフィール写真のみを受け取ります。', 'Google 계정으로 안전하게 로그인하세요. 이름, 이메일 주소, 프로필 사진만 받습니다.', 'Безопасный вход с аккаунтом Google. Мы получаем только ваше имя, адрес эл. почты и фото профиля.', 'تسجيل دخول آمن بحساب Google الخاص بك. نتلقى فقط اسمك وبريدك الإلكتروني وصورتك الشخصية.'),
    'Accounts are for favourites, enquiries, inspection requests and notifications. Browsing and searching stay open to everyone.': L('账户可用于收藏夹、询价、检测请求和通知。任何人都可以自由浏览和搜索。', 'Konten sind für Favoriten, Anfragen, Prüfwünsche und Benachrichtigungen. Stöbern und Suchen stehen allen offen.', 'Les comptes servent aux favoris, demandes, inspections et notifications. La navigation et la recherche restent ouvertes à tous.', 'Las cuentas son para favoritos, consultas, solicitudes de inspección y notificaciones. Explorar y buscar está abierto a todos.', 'Gli account servono per preferiti, richieste, ispezioni e notifiche. Sfogliare e cercare resta aperto a tutti.', 'アカウントはお気に入り、お問い合わせ、検査リクエスト、通知用です。閲覧と検索はどなたでもご利用いただけます。', '계정은 즐겨찾기, 문의, 검사 요청 및 알림용입니다. 둘러보기와 검색은 누구나 이용할 수 있습니다.', 'Аккаунт нужен для избранного, запросов, заявок на осмотр и уведомлений. Просмотр и поиск открыты для всех.', 'الحسابات مخصصة للمفضلة والاستفسارات وطلبات الفحص والإشعارات. تصفح الموقع والبحث متاحان للجميع.'),
    'SECURE PURCHASE': L('安全购买', 'SICHERER KAUF', 'ACHAT SÉCURISÉ', 'COMPRA SEGURA', 'ACQUISTO SICURO', '安全な購入', '안전한 구매', 'БЕЗОПАСНАЯ ПОКУПКА', 'شراء آمن'),
    'Three steps: review your vehicle, add your details, then pay. The price and the bank details are read from our live records.': L('三个步骤：查看车辆、填写信息、然后付款。价格和银行信息均来自我们的实时记录。', 'Drei Schritte: Fahrzeug prüfen, Daten eingeben, dann bezahlen. Preis und Bankdaten stammen aus unseren Live-Daten.', 'Trois étapes : vérifiez votre véhicule, saisissez vos coordonnées, puis payez. Le prix et les coordonnées bancaires proviennent de nos données en temps réel.', 'Tres pasos: revisa tu vehículo, añade tus datos y paga. El precio y los datos bancarios se leen de nuestros registros en vivo.', 'Tre passaggi: rivedi il veicolo, inserisci i tuoi dati, poi paga. Prezzo e dati bancari provengono dai nostri record in tempo reale.', '3ステップ：車両を確認し、情報を入力して、お支払いください。価格と銀行情報は最新の記録から取得されます。', '3단계: 차량 확인, 정보 입력, 결제. 가격과 은행 정보는 실시간 기록에서 가져옵니다.', 'Три шага: проверьте автомобиль, укажите данные, затем оплатите. Цена и банковские реквизиты берутся из наших актуальных данных.', 'ثلاث خطوات: راجع مركبتك، أضف بياناتك، ثم ادفع. يتم قراءة السعر والتفاصيل البنكية من سجلاتنا المباشرة.'),
    '1 Review': L('1 查看', '1 Prüfen', '1 Vérification', '1 Revisión', '1 Revisione', '1 確認', '1 확인', '1 Проверка', '1 المراجعة'),
    '2 Details': L('2 信息', '2 Daten', '2 Coordonnées', '2 Datos', '2 Dati', '2 詳細', '2 정보', '2 Данные', '2 البيانات'),
    '3 Payment': L('3 付款', '3 Zahlung', '3 Paiement', '3 Pago', '3 Pagamento', '3 支払い', '3 결제', '3 Оплата', '3 الدفع'),
    '← Back to vehicle': L('← 返回车辆', '← Zurück zum Fahrzeug', '← Retour au véhicule', '← Volver al vehículo', '← Torna al veicolo', '← 車両に戻る', '← 차량으로 돌아가기', '← Назад к автомобилю', '← عودة إلى المركبة'),
    'This is the exact vehicle record you are purchasing.': L('这是您要购买的确切车辆记录。', 'Dies ist genau der Fahrzeugdatensatz, den Sie kaufen.', 'Voici la fiche exacte du véhicule que vous achetez.', 'Este es el registro exacto del vehículo que compras.', 'Questo è il record esatto del veicolo che stai acquistando.', 'これは購入する車両の正確な記録です。', '구매하시는 차량의 정확한 기록입니다.', 'Это точная запись автомобиля, который вы покупаете.', 'هذا هو السجل الدقيق للمركبة التي تشتريها.'),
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

  /* dynamic-count patterns (text varies with the number) */
  var PATTERNS = [
    [/^(\d+) vehicles? found · showing all$/, {
      zh: '找到 $1 辆车 · 显示全部', de: '$1 Fahrzeuge gefunden · alle angezeigt', fr: '$1 véhicules trouvés · tous affichés',
      es: '$1 vehículos encontrados · mostrando todos', it: '$1 veicoli trovati · tutti visualizzati', ja: '$1台の車両 · すべて表示',
      ko: '차량 $1대 · 전체 표시', ru: 'Найдено автомобилей: $1 · показаны все', ar: 'وجدنا $1 مركبة · عرض الكل',
    }],
  ];

  var api = {
    DICT: DICT, LANGS: LANGS, AFRICA: AFRICA, resolveLang: resolveLang, langFromBrowser: langFromBrowser,
    current: 'en', PATTERNS: PATTERNS,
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
    var wantLang = api.current === 'zh' ? 'zh-CN' : api.current;
    var wantDir = RTL[api.current] ? 'rtl' : 'ltr';
    if (document.documentElement.lang !== wantLang) document.documentElement.lang = wantLang;
    if (document.documentElement.dir !== wantDir) document.documentElement.dir = wantDir;
    var btn = document.getElementById('langBtnCode');
    if (btn) {
      var meta = LANGS.find(function (l) { return l.code === api.current; });
      var want = meta ? meta.short : 'EN';
      if (btn.textContent !== want) btn.textContent = want;
    }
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
          var suffix = '';
          if (t == null) {
            /* tolerate trailing decorations like "Company information →" */
            var stripped = key.replace(/[\s→›»]+$/, '');
            if (stripped !== key && dict[stripped] != null) { t = dict[stripped]; suffix = key.slice(stripped.length); }
          }
          if (t == null) {
            for (var pi = 0; pi < PATTERNS.length; pi++) {
              var m = key.match(PATTERNS[pi][0]);
              var tpl = PATTERNS[pi][1][api.current];
              if (m && tpl) { t = tpl.replace('$1', m[1]); break; }
            }
          }
          if (t == null) return;
          var lead = raw.slice(0, raw.length - raw.trimStart().length);
          var trail = raw.slice(raw.trimEnd().length);
          var nextVal = lead + t + suffix + trail;
          /* only write on a real change — reassigning identical text would
           * re-trigger the observer forever (tight microtask loop) */
          if (nextVal !== raw) n.nodeValue = nextVal;
        });
        document.querySelectorAll('[placeholder]').forEach(function (el) {
          var v = el.getAttribute('placeholder');
          if (v && dict[v.trim()] != null && dict[v.trim()] !== v) el.setAttribute('placeholder', dict[v.trim()]);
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
    var els = Array.prototype.slice.call((root || document).querySelectorAll('.detail-desc, .d-sec p'));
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
    /* microtask debounce: runs promptly even in background tabs (rAF and
     * timers are throttled there, which delayed translations) */
    Promise.resolve().then(function () {
      if (!scheduled) return;
      scheduled = false;
      applyTranslations(document.body);
    });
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
