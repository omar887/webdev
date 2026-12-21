import axios from 'axios'
let base = "http://localhost:3000/"
if (import.meta.env.VITE_API_URL) {
    base = import.meta.env.VITE_API_URL
}
const api = axios.create({baseURL:base, withCredentials:true})
function okay(success){
    return success
}
async function notokay(failure){
    if(failure.response?.data?.error=="expired" ){
        try{
            await api.post('/api/auth/refresh')
            return api(failure.config)
        }
        catch(errrefresh){
            return Promise.reject(errrefresh)
        }
    }
    return Promise.reject(failure)

}
api.interceptors.response.use(okay,notokay)


export function getFeed(sort = "hot", offset = 0, limit = 25) {
    return api
        .get("/api/posts", { params: { sort, offset, limit } })
        .then((res) => res.data)   // { posts, hasMore, nextOffset }
}

export default api
