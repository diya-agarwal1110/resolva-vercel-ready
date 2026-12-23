const crypto = require('crypto');
const { Pool } = require('pg');

let pool;
function db() {
  if (!pool) {
    const connectionString = process.env.POSTGRES_URL || process.env.DATABASE_URL;
    if (!connectionString) throw new Error('Missing POSTGRES_URL. Add a Vercel Postgres/Neon database and set POSTGRES_URL.');
    pool = new Pool({
      connectionString,
      ssl: { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000
    });
  }
  return pool;
}
const hash = (value, salt) => crypto.scryptSync(value, salt, 64).toString('hex');
const demoUsers = [
  { email: 'student@resolva.demo', role: 'student', name: 'Diya Agarwal', id: 'STU1025', password: 'Student@123' },
  { email: 'admin@resolva.demo', role: 'admin', name: 'Campus Administrator', id: 'ADM001', password: 'Admin@123' },
  { email: 'staff@resolva.demo', role: 'staff', name: 'Rahul Sharma', id: 'STF001', password: 'Staff@123' }
];
const seed = [
 {id:'INC-1042',title:'Wi-Fi not working in Lab 3',category:'Wi-Fi / Internet',location:'Lab 3',description:'No internet connection on multiple systems.',student:'Arzoo Rani',studentId:'STU1024',affected:4,duration:2,safety:15,locationImportance:75,frequency:65,status:'Assigned',assignedDepartment:'IT / Network Team',assignedStaff:'Rahul Sharma',evidence:[],created:'Today, 10:42 AM',reports:4,verification:null},
 {id:'INC-1041',title:'Water leakage – Room 204',category:'Water / Leakage',location:'Room 204',description:'Leakage near ceiling and wall.',student:'Diya Agarwal',studentId:'STU1025',affected:12,duration:5,safety:60,locationImportance:70,frequency:90,status:'In Progress',assignedDepartment:'Plumbing / Civil',assignedStaff:'Suresh Yadav',evidence:[],created:'Yesterday, 2:15 PM',reports:8,verification:null},
 {id:'INC-1040',title:'Electrical leakage near corridor',category:'Electricity',location:'Block A Corridor',description:'Sparking noticed near switchboard.',student:'Gauri Gupta',studentId:'STU1026',affected:30,duration:1,safety:100,locationImportance:90,frequency:70,status:'Resolved',assignedDepartment:'Electrical Maintenance',assignedStaff:'Amit Kumar',evidence:[],created:'Yesterday, 9:20 AM',reports:3,verification:null}
];

let initialized;

async function init() {
  if (!initialized) {
    initialized = (async () => {
      const client = await db().connect();

      try {
        await client.query('BEGIN');

        // Prevent simultaneous database initialization
        await client.query(
          'SELECT pg_advisory_xact_lock(731942, 1)'
        );

        await client.query(`
          CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            role TEXT NOT NULL,
            salt TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);

        await client.query(`
          CREATE TABLE IF NOT EXISTS incidents (
            id TEXT PRIMARY KEY,
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);

        await client.query(`
          CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id)
              ON DELETE CASCADE,
            role TEXT NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL
          )
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS notifications (
            id BIGSERIAL PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            incident_id TEXT NOT NULL,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            read_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);

        for (const u of demoUsers) {
          const salt = crypto.randomBytes(16).toString('hex');

          await client.query(
            `INSERT INTO users
            (id,name,email,role,salt,password_hash)
            VALUES($1,$2,$3,$4,$5,$6)
            ON CONFLICT(email) DO NOTHING`,
            [
              u.id,
              u.name,
              u.email,
              u.role,
              salt,
              hash(u.password, salt)
            ]
          );
        }

        for (const item of seed) {
          await client.query(
            `INSERT INTO incidents(id,data)
             VALUES($1,$2::jsonb)
             ON CONFLICT(id) DO NOTHING`,
            [item.id, JSON.stringify(item)]
          );
        }
        // Keep older demo incidents actionable when the project has only the demo staff account.
        await client.query(`
          UPDATE incidents i
          SET data=jsonb_set(i.data,'{assignedStaff}',to_jsonb((
            SELECT u.name FROM users u WHERE u.role='staff' ORDER BY u.created_at LIMIT 1
          )))
          WHERE NOT EXISTS (
            SELECT 1 FROM users u WHERE u.role='staff' AND u.name=i.data->>'assignedStaff'
          )
          AND EXISTS (SELECT 1 FROM users u WHERE u.role='staff')
        `);

        await client.query('COMMIT');

      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    })();
  }

  try {
    await initialized;
  } catch (error) {
    initialized = null;
    throw error;
  }
}

function send(res, status, body) { return res.status(status).json(body); }
async function createSession(p, user) {
  const token = crypto.randomBytes(32).toString('hex');
  await p.query(`INSERT INTO sessions(token,user_id,role,expires_at)
    VALUES($1,$2,$3,NOW()+INTERVAL '7 days')`, [token,user.id,user.role]);
  return token;
}
async function auth(req, p) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i,'');
  if (!token) return null;
  const result = await p.query(`SELECT user_id,role FROM sessions WHERE token=$1 AND expires_at>NOW()`,[token]);
  return result.rows[0] || null;
}

module.exports = async (req, res) => {
  try {
    await init();
    const p = db();
    const url = new URL(req.url, `https://${req.headers.host || 'localhost'}`);

    const route = url.pathname
      .replace(/^\/api(?=\/|$)/, '')
      .replace(/\/$/, '') || '/';

    console.log('RESOLVA ROUTE DEBUG:', {
      method: req.method,
      originalUrl: req.url,
      pathname: url.pathname,
      route: route
    });

    if (req.method === 'GET' && route === '/health') {
      await p.query('SELECT 1');
      return send(res,200,{ok:true,database:'PostgreSQL',provider:'Vercel Postgres / Neon'});
    }
    if (req.method === 'POST' && route === '/register') {
      const {name,email,password,role,adminCode} = req.body || {};
      const cleanName=String(name||'').trim(), cleanEmail=String(email||'').trim().toLowerCase(), pass=String(password||'');
      if(cleanName.length<2 || cleanName.length>70) return send(res,400,{error:'Name must be 2–70 characters'});
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return send(res,400,{error:'Enter a valid email address'});
      if(pass.length<8 || !/[A-Za-z]/.test(pass) || !/[0-9]/.test(pass)) return send(res,400,{error:'Password must be at least 8 characters and include a number'});
      if(!['student','staff','admin'].includes(role)) return send(res,400,{error:'Choose a valid account role'});
      if(role==='admin' && (!process.env.RESOLVA_ADMIN_INVITE || adminCode !== process.env.RESOLVA_ADMIN_INVITE))
        return send(res,403,{error:'Admin registration is disabled or the invite code is incorrect. Configure RESOLVA_ADMIN_INVITE in Vercel.'});
      const exists=await p.query('SELECT id FROM users WHERE email=$1',[cleanEmail]);
      if(exists.rowCount) return send(res,409,{error:'An account with this email already exists'});
      const prefix=role==='student'?'STU':role==='staff'?'STF':'ADM';
      const count=await p.query('SELECT COUNT(*)::int AS count FROM users WHERE role=$1',[role]);
      const id=prefix+String(1000+count.rows[0].count+1).padStart(4,'0');
      const salt=crypto.randomBytes(16).toString('hex');
      try {
        await p.query('INSERT INTO users(id,name,email,role,salt,password_hash) VALUES($1,$2,$3,$4,$5,$6)',
          [id,cleanName,cleanEmail,role,salt,hash(pass,salt)]);
      } catch(e) {
        if(e.code==='23505') return send(res,409,{error:'An account with this email already exists'});
        throw e;
      }
      const user={id,name:cleanName,email:cleanEmail,role};
      return send(res,201,{token:await createSession(p,user),user});
    }
    if (req.method === 'POST' && route === '/login') {
      const {email,password,role}=req.body||{};
      const result=await p.query('SELECT id,name,email,role,salt,password_hash FROM users WHERE email=$1 AND role=$2',
        [String(email||'').trim().toLowerCase(),role]);
      const u=result.rows[0];
      if(!u) return send(res,401,{error:'Invalid email, password or role'});
      const supplied=Buffer.from(hash(String(password||''),u.salt),'hex');
      const stored=Buffer.from(u.password_hash,'hex');
      if(supplied.length!==stored.length || !crypto.timingSafeEqual(supplied,stored))
        return send(res,401,{error:'Invalid email, password or role'});
      const user={id:u.id,name:u.name,email:u.email,role:u.role};
      return send(res,200,{token:await createSession(p,user),user});
    }
    if (req.method === 'GET' && route === '/notifications') {
      const user=await auth(req,p);
      if(!user) return send(res,401,{error:'Please sign in'});
      const result=await p.query('SELECT id,incident_id,title,message,read_at,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30',[user.user_id]);
      return send(res,200,result.rows);
    }
    if (req.method === 'GET' && route === '/incidents') {
      const user=await auth(req,p);
      if(!user) return send(res,401,{error:'Please sign in'});
      let result;
      if(user.role==='student') result=await p.query("SELECT data FROM incidents WHERE data->>'studentId'=$1 ORDER BY created_at DESC",[user.user_id]);
      else if(user.role==='staff') { const who=await p.query('SELECT name FROM users WHERE id=$1',[user.user_id]); result=await p.query("SELECT data FROM incidents WHERE data->>'assignedStaff'=$1 ORDER BY created_at DESC",[who.rows[0]?.name||'']); }
      else result=await p.query('SELECT data FROM incidents ORDER BY created_at DESC');
      return send(res,200,result.rows.map(r=>r.data));
    }
    if (req.method === 'POST' && route === '/incidents') {
      const user=await auth(req,p);
      if(!user) return send(res,401,{error:'Please sign in to perform this action'});
      if(user.role!=='student') return send(res,403,{error:'Only student accounts can submit a complaint'});
      const item={...(req.body||{})};
      if(!item.id || !item.title) return send(res,400,{error:'Incident id and title are required'});
      const staffChoice=await p.query(`
        SELECT u.name FROM users u
        WHERE u.role='staff'
        ORDER BY (SELECT COUNT(*) FROM incidents i WHERE i.data->>'assignedStaff'=u.name AND i.data->>'status' NOT IN ('Closed','Resolved')) ASC,
                 u.created_at ASC
        LIMIT 1
      `);
      if(!staffChoice.rowCount) return send(res,409,{error:'No maintenance staff account is registered yet. Create a staff account first.'});
      item.assignedStaff=staffChoice.rows[0].name;
      item.status='Assigned';
      try {
        await p.query('INSERT INTO incidents(id,data) VALUES($1,$2::jsonb)',[item.id,JSON.stringify(item)]);
        return send(res,201,item);
      } catch(e) {
        if(e.code==='23505') return send(res,409,{error:'Incident id already exists'});
        throw e;
      }
    }
    const patchMatch=route.match(/^\/incidents\/([^/]+)$/);
    if(req.method==='PATCH' && patchMatch) {
      const user=await auth(req,p);
      if(!user) return send(res,401,{error:'Please sign in to perform this action'});
      const id=decodeURIComponent(patchMatch[1]);
      const found=await p.query('SELECT data FROM incidents WHERE id=$1',[id]);
      if(!found.rowCount) return send(res,404,{error:'Incident not found'});
      const previous=found.rows[0].data;
      const patch=req.body||{};
      if(user.role==='student') {
        if(previous.studentId!==user.user_id) return send(res,403,{error:'You can verify only your own complaint'});
        if(previous.status!=='Resolved' || !['Closed','Reopened'].includes(patch.status) || !['Fixed','Still Occurring'].includes(patch.verification))
          return send(res,403,{error:'Student verification is available after staff marks the complaint resolved'});
        if(Object.keys(patch).some(k=>!['status','verification'].includes(k))) return send(res,403,{error:'Students can only verify the resolution'});
      } else if(user.role==='staff') {
        const staff=await p.query('SELECT name FROM users WHERE id=$1',[user.user_id]);
        if(previous.assignedStaff!==staff.rows[0]?.name) return send(res,403,{error:'This complaint is not assigned to you'});
        if(Object.keys(patch).some(k=>!['status','repairEvidence'].includes(k)) || !['In Progress','Resolved'].includes(patch.status||previous.status))
          return send(res,403,{error:'Invalid maintenance update'});
        if(patch.status==='In Progress' && !['Assigned','Reopened'].includes(previous.status)) return send(res,409,{error:'This complaint cannot be started from its current status'});
        if(patch.status==='Resolved' && previous.status!=='In Progress') return send(res,409,{error:'Start the work before marking it resolved'});
      } else if(user.role==='admin') {
        if(Object.keys(patch).some(k=>!['status','assignedStaff','assignedDepartment','repairEvidence'].includes(k))) return send(res,403,{error:'Invalid admin update'});
      } else return send(res,403,{error:'Not authorized'});
      const item={...previous,...patch,updatedAt:new Date().toISOString()};
      await p.query('UPDATE incidents SET data=$1::jsonb WHERE id=$2',[JSON.stringify(item),id]);
      if(user.role==='staff' && patch.status==='Resolved') {
        await p.query(`INSERT INTO notifications(user_id,incident_id,title,message)
          VALUES($1,$2,$3,$4)`,[previous.studentId,id,'Complaint marked as resolved',`Your complaint ${id} has been marked as resolved by ${previous.assignedStaff}. Please sign in and confirm whether the issue has been fixed.`]);
      }
      if(user.role==='student' && patch.status==='Reopened') {
        const staffUser=await p.query('SELECT id FROM users WHERE name=$1 AND role=$2 LIMIT 1',[previous.assignedStaff,'staff']);
        if(staffUser.rowCount) await p.query(`INSERT INTO notifications(user_id,incident_id,title,message) VALUES($1,$2,$3,$4)`,[staffUser.rows[0].id,id,'Complaint reopened by student',`The student reported that complaint ${id} is still not fixed. Please inspect it again.`]);
      }
      return send(res,200,item);
    }
    return send(res,404,{error:'API route not found'});
  } catch (error) {
    console.error('RESOLVA API error:',error);
    return send(res,500,{error: error.message && error.message.includes('POSTGRES_URL')
      ? error.message : 'Server error. Check Vercel function logs and database configuration.'});
  }
};
