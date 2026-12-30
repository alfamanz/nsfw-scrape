// NekoPoi server plugin — thin adapter over the standalone module in dataset_video/adult/.
// Endpoints: /nekopoi/home, /nekopoi/search, /nekopoi/category, /nekopoi/detail,
//            /nekopoi/resolve, /nekopoi/download
import mod from '../../dataset_video/adult/nekopoi.js';

export async function home(params = {}) { return mod.home(params); }
export async function search(params = {}) { return mod.search(params); }
export async function category(params = {}) { return mod.category(params); }
export async function detail(params = {}) { return mod.detail(params); }
// /nekopoi/resolve?url=<ouo-url> -> { resolved: <real url> }
export async function resolve(params = {}) { return mod.resolveOuo(params.url); }
// /nekopoi/download?url=<pixeldrain-url>&out=name -> downloads to dataset_video/adult/
export async function download(params = {}) { return mod.downloadPixeldrain(params); }

export default { name: 'nekopoi', home, search, category, detail, resolve, download };
