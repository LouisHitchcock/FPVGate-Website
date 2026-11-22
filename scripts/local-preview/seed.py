"""Build local-only demo databases. Never connects to production."""
from pathlib import Path
import sqlite3
import json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / '.tmp'
OUTPUT.mkdir(exist_ok=True)


def apply(db, path):
    statement = ''
    for line in path.read_text(encoding='utf-8').splitlines():
        statement += line + '\n'
        if sqlite3.complete_statement(statement):
            try:
                db.execute(statement)
            except sqlite3.OperationalError as error:
                if 'duplicate column' not in str(error):
                    raise
            statement = ''


def dump(db, name):
    statements = [line for line in db.iterdump() if line not in ('BEGIN TRANSACTION;', 'COMMIT;')]
    def priority(sql):
        if sql.startswith('CREATE TABLE'): return 0
        if 'sqlite_sequence' in sql: return 9
        if sql.startswith('CREATE '): return 8
        if 'INSERT INTO "orders"' in sql or 'INSERT INTO "inventory"' in sql: return 1
        if 'INSERT INTO "support_tickets"' in sql: return 2
        if 'INSERT INTO "support_messages"' in sql: return 4
        return 3
    text = '\n'.join(sorted(statements, key=priority))
    (OUTPUT / name).write_text(text, encoding='utf-8')


now = datetime.now(timezone.utc)
today = now.astimezone(ZoneInfo('Europe/London')).strftime('%d%m%Y')
yesterday = (now - timedelta(days=1)).astimezone(ZoneInfo('Europe/London')).strftime('%d%m%Y')
store = sqlite3.connect(':memory:')
apply(store, ROOT / 'store/schema.sql')
for name in ['migration_inventory_products.sql', 'migration_product_descriptions.sql', 'migration_categories.sql']:
    apply(store, ROOT / 'store' / name)
for migration in sorted((ROOT / 'store/migrations').glob('*.sql')):
    apply(store, migration)
store.execute("ALTER TABLE orders ADD COLUMN labels TEXT DEFAULT '[]'")
store.execute('ALTER TABLE orders ADD COLUMN archived INTEGER DEFAULT 0')
for product_id, name, price, cost, stock, category, featured, variants, status, release in [
    ('demo-novacore', 'FPVGate Novacore AIO', 54.99, 20, 12, 'fpvgate', 1, [], 'published', None),
    ('demo-c5mk', 'FPVGate C5MK AIO', 37.99, 15, 8, 'fpvgate', 0, [{'id':'kit','name':'DIY Kit','price':29.99},{'id':'built','name':'Pre assembled','price':37.99}], 'published', None),
    ('demo-component', 'Demo receiver component', 8.99, 3, 20, 'components', 0, [], 'published', None),
    ('demo-tool', 'Demo solder practice board', 3.20, 1, 30, 'misc', 0, [], 'published', None),
    ('demo-scheduled', 'Scheduled product — local demo', 24.99, 10, 5, 'fpvgate', 0, [], 'scheduled', (now+timedelta(days=2)).isoformat()),
]:
    store.execute('INSERT INTO inventory(product_id,product_name,sku,price,unit_cost,stock_quantity,category,featured,variants,publication_status,release_at,description,short_description,image_url) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                  (product_id,name,product_id,price,cost,stock,category,featured,json.dumps(variants),status,release,'Local demonstration product. Prices and costs are sample data.','Local review product','/logo-black.png'))
items = [{'id':'demo-novacore','name':'FPVGate Novacore AIO','price':54.99,'quantity':1,'totalPrice':54.99}]
address = {'name':'Alex Demo','email':'alex@example.invalid','address1':'Example Street','city':'Example Town','postalCode':'TEST 1','country':'GB','phone':'00000000000'}
for i, number, status, date in [(1,today+'01','new',now),(2,today+'02','shipped',now),(3,yesterday+'01','completed',now-timedelta(days=1)),(4,'FPVG-0030','completed',now-timedelta(days=5))]:
    store.execute('INSERT INTO orders(id,stripe_session_id,invoice_number,customer_name,customer_email,shipping_address,items,subtotal,shipping_fees,total,status,created_at,labels) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
                  (i,'demo_'+str(i),number,'Alex Demo','alex@example.invalid',json.dumps(address),json.dumps(items),54.99,4.5,59.49,status,date.strftime('%Y-%m-%d %H:%M:%S'),'[]'))
store.execute('INSERT INTO order_number_counters(day,last_sequence) VALUES(?,2)',(today,))
store.execute('INSERT INTO order_number_counters(day,last_sequence) VALUES(?,1)',(yesterday,))
for id_, type_, subject, app in [
    ('11111111-1111-4111-8111-111111111111','support','Help with my timer',{'topic':'Faulty device','order_reference':today+'01','message':'Can you help troubleshoot this demo timer?'}),
    ('22222222-2222-4222-8222-222222222222','distributor','Stocking FPVGate in our demo store',{'business':'Demo FPV Store','country':'Demo market','channels':'Online store','products':'Novacore AIO and C5MK AIO','quantity':'Opening batch to discuss'}),
]:
    store.execute("INSERT INTO support_tickets(id,reference,type,subject,contact_name,email,application,notification_status,discord_notification_status) VALUES(?,?,?,?,?,?,?,'sent','sent')",(id_,'FPV-DEMO-'+type_.upper(),type_,subject,'Alex Demo','alex@example.invalid',json.dumps(app)))
    store.execute("INSERT INTO support_messages(id,ticket_id,kind,body) VALUES(?,?,'application',?)",('message-'+type_,id_,app.get('message','We would like to discuss stocking timers.')))
store.execute("INSERT INTO allowed_users(email,name) VALUES('local-review@example.invalid','Local reviewer')")
dump(store, 'preview-store.sql')
analytics = sqlite3.connect(':memory:')
apply(analytics, ROOT / 'analytics/schema.sql')
apply(analytics, ROOT / 'analytics/migration_retention.sql')
for day in range(7):
    for event in ['page_view','flash_started','flash_complete','c5_build_selected','c5_flash_started','c5_flash_complete','store_view']:
        analytics.execute('INSERT INTO analytics_events(event_name,board,version,country,ip_hash,timestamp) VALUES(?,?,?,?,?,?)',(event,'xiao','Demo version','GB','demo-user-'+str(day%3),(now-timedelta(days=day)).isoformat()))
dump(analytics, 'preview-analytics.sql')
print('Built local-only store and analytics demo data. No live data accessed.')
