import axios from 'axios'
const base = "http://localhost:3000/"
const api = axios.create({baseURL:base, withCredentials:true})
function okay(success){
    return success
}
async function notokay(failure){
    if(failure.response?.data?.error=="expired" ){
        try{
            await api.post('/api/refreshtoken')
            return api(failure.config)
        }
        catch(errrefresh){
            return Promise.reject(errrefresh)
        }
    }
    return Promise.reject(failure)

}
api.interceptors.response.use(okay,notokay)
export default api
